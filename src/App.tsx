import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Board } from './components/Board';
import { CopyTeamImageButton } from './components/CopyTeamImageButton';
import { ClubRosterDialog } from './components/ClubRosterDialog';
import { RosterSidebar } from './components/RosterSidebar';
import { RoundBar, type BoardView } from './components/RoundBar';
import { RoundsOverview } from './components/RoundsOverview';
import { useSlotDrag, type DragSource, type DropTarget } from './components/useSlotDrag';
import { SettingsDialog } from './components/SettingsDialog';
import { ShareDialog } from './components/ShareDialog';
import { UmaPicker } from './components/UmaPicker';
import { defaultRoster } from './config/presets';
import { loadCatalog, type Catalog, type CatalogLoad } from './data/catalog';
import { ClubStore, indexMembers, memberKey, useClub } from './state/club';
import { boardIssues, buildConflictMap, type BoardIssue, type ConflictMap } from './state/conflicts';
import {
  MAX_TEAMS,
  allLanes,
  filledSlots,
  roundLanes,
  totalSlots,
  type Roster,
} from './state/model';
import { previousPlacements } from './state/rounds';
import { RosterStore, useRoster } from './state/rosterStore';
import { LocalStorageAdapter } from './sync/localStorageAdapter';
import { clearHash, readRosterFromHash } from './sync/urlAdapter';
import { LiveBar } from './components/LiveBar';
import { liveSyncEnabled } from './sync/live/config';
import {
  BOARD_ROOM_KEY,
  CLUB_ROOM_KEY,
  boardSpec,
  clubSpec,
  readLiveLink,
  showLiveLinkInAddressBar,
} from './sync/live/rooms';
import { LiveSession, useSession } from './sync/live/session';
import type { ClubMember } from './state/club';
import type { RosterAction } from './state/rosterStore';

const localAdapter = new LocalStorageAdapter();
const clubStore = new ClubStore();
const clubSession = liveSyncEnabled ? new LiveSession(clubSpec, clubStore, CLUB_ROOM_KEY) : null;
const CLUB_BACKUP_KEY = 'ccp.club.backup';

/**
 * Joins a shared club roster. The first time a device joins one, its own list (if it has
 * one) can be added to the shared list; otherwise it is kept aside as a backup.
 */
function joinClubRoom(roomId: string) {
  if (!clubSession || clubSession.roomId === roomId) return;
  const local = clubStore.getState().filter((member) => member.name.trim());
  const firstVisit = clubSession.savedRoomId() !== roomId;
  let toMerge: ClubMember[] = [];
  if (firstVisit && local.length > 0) {
    try {
      localStorage.setItem(CLUB_BACKUP_KEY, JSON.stringify(local));
    } catch {
      // Best effort only.
    }
    if (
      window.confirm(
        `You're joining a shared club roster. Add the ${local.length} ${local.length === 1 ? 'member' : 'members'} from your own list on this device to it?\n\nOK adds them. Cancel uses the shared list as it is.`,
      )
    ) {
      toMerge = local;
    }
  }
  clubSession.join(roomId, () => {
    if (toMerge.length > 0) clubStore.dispatch({ type: 'merge', members: toMerge });
  });
}
const MEMBER_LIST_ID = 'club-member-names';
const SIDEBAR_KEY = 'ccp.sidebar.open';

function loadSidebarOpen(): boolean {
  try {
    const saved = localStorage.getItem(SIDEBAR_KEY);
    // Open by default on wide screens, where it doesn't cover the board.
    return saved == null ? window.innerWidth >= 900 : saved === '1';
  } catch {
    return true;
  }
}


interface Boot {
  store: RosterStore;
  /** Live-room connection for the board; null when the site has no Supabase project. */
  session: LiveSession<Roster, RosterAction> | null;
  catalog: Catalog;
  catalogSource: CatalogLoad['source'];
  /** True when the board came from someone else's share link rather than local autosave. */
  fromShareLink: boolean;
}

function useBoot() {
  const [boot, setBoot] = useState<Boot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      // A share link always wins over local autosave: opening one should show that board.
      const shared = readRosterFromHash();
      let initial: Roster | null = shared;
      if (!initial) initial = await localAdapter.load();

      try {
        const load = await loadCatalog((refreshed) => {
          if (!cancelled) setCatalog(refreshed.catalog);
        });
        if (cancelled) return;
        setCatalog(load.catalog);
        const store = new RosterStore(initial ?? defaultRoster());
        setBoot({
          store,
          session: liveSyncEnabled ? new LiveSession(boardSpec, store, BOARD_ROOM_KEY) : null,
          catalog: load.catalog,
          catalogSource: load.source,
          fromShareLink: shared != null,
        });
      } catch {
        if (!cancelled) setError('Could not load the uma list. Check your connection and reload.');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  return { boot, catalog, error };
}

export function App() {
  const { boot, catalog, error } = useBoot();

  if (error) {
    return (
      <div className="app">
        <div className="notice notice-error">{error}</div>
      </div>
    );
  }

  if (!boot || !catalog) {
    return <div className="loading">Loading uma list...</div>;
  }

  return <Picker boot={boot} catalog={catalog} />;
}

function Picker({ boot, catalog }: { boot: Boot; catalog: Catalog }) {
  const { store, session } = boot;
  const roster = useRoster(store);
  const boardLive = useSession(session);
  const clubLive = useSession(clubSession);

  // Rejoin live rooms: the ones in the link that was opened, otherwise the ones this device
  // was in last time. Opening a snapshot link means working on that snapshot locally.
  useEffect(() => {
    if (!session) return;
    const link = readLiveLink();
    if (boot.fromShareLink) session.leave();
    else {
      const board = link?.board ?? session.savedRoomId();
      if (board) session.join(board);
    }
    const club = link?.club ?? clubSession?.savedRoomId();
    if (club) joinClubRoom(club);
  }, [session, boot.fromShareLink]);

  useEffect(() => {
    if (!session) return;
    showLiveLinkInAddressBar({ board: boardLive.roomId, club: clubLive.roomId });
  }, [session, boardLive.roomId, clubLive.roomId]);

  // A live board carries its club roster, so everyone on the board shares one roster. The
  // first device to load a board without one attaches the roster it's already sharing, or
  // starts sharing its own list.
  const attachingClub = useRef(false);
  const boardClubRoom = roster.clubRoomId;
  useEffect(() => {
    if (!session || !clubSession || !boardLive.roomId || boardLive.status !== 'live') return;
    if (boardClubRoom) {
      if (clubLive.roomId !== boardClubRoom) joinClubRoom(boardClubRoom);
      return;
    }
    if (attachingClub.current) return;
    attachingClub.current = true;
    (clubLive.roomId ? Promise.resolve(clubLive.roomId) : clubSession.create())
      .then((roomId) => store.dispatch({ type: 'setClubRoom', roomId }))
      .catch(() => {
        // Retried the next time the board reconnects.
      })
      .finally(() => {
        attachingClub.current = false;
      });
  }, [session, store, boardLive.roomId, boardLive.status, boardClubRoom, clubLive.roomId]);

  const [pickerSlotId, setPickerSlotId] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [showClub, setShowClub] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(loadSidebarOpen);
  const toggleSidebar = () =>
    setSidebarOpen((open) => {
      try {
        localStorage.setItem(SIDEBAR_KEY, open ? '0' : '1');
      } catch {
        // Not saved; still applies for this visit.
      }
      return !open;
    });
  const members = useClub(clubStore);
  const membersByName = useMemo(() => indexMembers(members), [members]);
  const [sharedBannerOpen, setSharedBannerOpen] = useState(boot.fromShareLink);

  // The board this session started from, so the first real edit can be detected.
  const baselineRoster = useRef(roster);

  // Pasting a share link into the address bar while the app is already open only changes
  // the hash, which never remounts anything, so the new board has to be picked up here.
  useEffect(() => {
    const onHashChange = () => {
      const link = session ? readLiveLink() : null;
      if (link) {
        if (link.board) session?.join(link.board);
        if (link.club) joinClubRoom(link.club);
        return;
      }
      const shared = readRosterFromHash();
      if (!shared) return;
      // Leave first, or the snapshot would replace the live board for everyone.
      session?.leave();
      baselineRoster.current = shared;
      store.dispatch({ type: 'replace', roster: shared });
      setSharedBannerOpen(true);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [store, session]);

  // Once the board has been edited it is no longer the board that was shared, and leaving
  // the stale link in the address bar would silently discard those edits on reload.
  useEffect(() => {
    if (roster !== baselineRoster.current) clearHash();
  }, [roster]);

  // Autosave. Debounced so typing a player name doesn't hammer localStorage.
  const saveTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => void localAdapter.save(roster), 400);
    return () => window.clearTimeout(saveTimer.current);
  }, [roster]);

  // Which round is on screen. Local to this device, so officers can look at different rounds.
  const [roundChoice, setRoundIndex] = useState(0);
  const roundIndex = Math.min(roundChoice, roster.rounds.length - 1);
  const round = roster.rounds[roundIndex];
  const [view, setView] = useState<BoardView>('board');
  const teamElements = useRef(new Map<string, HTMLElement>());
  const multiRound = roster.rounds.length > 1;
  const boardView = multiRound ? view : 'board';

  // Each team is its own board: uniques are only enforced within a team (and, when the board
  // locks umas across rounds, against that same team's other rounds).
  const conflictsByTeam = useMemo(() => {
    const map = new Map<string, ConflictMap>();
    round.teams.forEach((team, teamIndex) => {
      const otherRounds = roster.rounds
        .filter((other) => other !== round && other.teams[teamIndex])
        .map((other) => ({ roundName: other.name, team: other.teams[teamIndex] }));
      map.set(team.id, buildConflictMap(team, roster.settings, catalog, otherRounds));
    });
    return map;
  }, [roster, round, catalog]);

  const previous = useMemo(
    () => (roundIndex > 0 ? previousPlacements(roster, roundIndex) : undefined),
    [roster, roundIndex],
  );

  const issuesByTeam = useMemo(() => {
    const map = new Map<string, BoardIssue[]>();
    for (const team of round.teams) {
      const conflicts = conflictsByTeam.get(team.id)!;
      map.set(team.id, boardIssues(team, roster.settings, catalog, conflicts));
    }
    return map;
  }, [roster, round, catalog, conflictsByTeam]);

  const issues = useMemo(() => {
    const multiTeam = round.teams.length > 1;
    const multiRound = roster.rounds.length > 1;
    return round.teams.flatMap((team) =>
      (issuesByTeam.get(team.id) ?? []).map((issue) => {
        let message = issue.message;
        if (multiTeam) message = `${team.name}: ${message}`;
        if (multiRound) message = `${round.name}: ${message}`;
        return { ...issue, message };
      }),
    );
  }, [round, roster.rounds.length, issuesByTeam]);
  const issueSlotIds = useMemo(() => new Set(issues.map((issue) => issue.slotId)), [issues]);

  const namesOnBoard = useMemo(
    () =>
      new Set(
        allLanes(roster)
          .flatMap((lane) => lane.slots.map((slot) => memberKey(slot.player)))
          .filter(Boolean),
      ),
    [roster],
  );

  // Which team(s) each player name is on this round, for the sidebar's "not in a team" filter.
  const placements = useMemo(() => {
    const map = new Map<string, string[]>();
    round.teams.forEach((team, index) => {
      const label = team.name.trim() || `Team ${index + 1}`;
      for (const lane of team.lanes) {
        for (const slot of lane.slots) {
          const key = memberKey(slot.player);
          if (!key) continue;
          const teams = map.get(key) ?? [];
          if (!teams.includes(label)) teams.push(label);
          map.set(key, teams);
        }
      }
    });
    return map;
  }, [round]);

  const dispatch = store.dispatch;

  const drag = useSlotDrag((source: DragSource, target: DropTarget) => {
    if (source.kind === 'member') {
      if (target.kind === 'slot') {
        dispatch({
          type: 'placeMember',
          slotId: target.slotId,
          player: source.name,
        });
      }
      return;
    }
    if (target.kind === 'slot') {
      dispatch({
        type: 'moveSlot',
        fromSlotId: source.slotId,
        toSlotId: target.slotId,
      });
    } else {
      dispatch({ type: 'clearSlot', slotId: source.slotId });
    }
  });

  const startFresh = useCallback(() => {
    if (session?.roomId) {
      if (
        !window.confirm(
          'Start a new board on this device? This stops syncing the live board here; it stays as it is for everyone else.',
        )
      ) {
        return;
      }
      session.leave();
    } else if (!window.confirm('Clear this board and start a new one?')) {
      return;
    }
    clearHash();
    setSharedBannerOpen(false);
    dispatch({ type: 'replace', roster: defaultRoster() });
  }, [dispatch, session]);

  const openSlot = useMemo(() => {
    if (!pickerSlotId) return null;
    for (const team of round.teams) {
      for (const lane of team.lanes) {
        const index = lane.slots.findIndex((slot) => slot.id === pickerSlotId);
        if (index >= 0) return { team, lane, slot: lane.slots[index], index };
      }
    }
    return null;
  }, [pickerSlotId, round]);

  // A slot whose row disappeared (deleted while its picker was open) closes itself.
  useEffect(() => {
    if (pickerSlotId && !openSlot) setPickerSlotId(null);
  }, [pickerSlotId, openSlot]);

  const lanes = roundLanes(round);
  const filled = filledSlots(lanes);
  const total = totalSlots(lanes);
  const multiTeam = round.teams.length > 1;
  const teamCount = round.teams.length;

  // The sidebar's team tabs: which team is in view, and jumping to one.
  const [activeTeamId, setActiveTeamId] = useState<string | null>(null);
  useEffect(() => {
    if (view !== 'board') return;
    const update = () => {
      let current: string | null = round.teams[0]?.id ?? null;
      for (const team of round.teams) {
        const element = teamElements.current.get(team.id);
        if (element && element.getBoundingClientRect().top <= window.innerHeight * 0.35) {
          current = team.id;
        }
      }
      setActiveTeamId(current);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [view, round]);

  const scrollToTeam = (teamId: string) => {
    setView('board');
    requestAnimationFrame(() => {
      const element = teamElements.current.get(teamId);
      if (!element) return;
      const top = element.getBoundingClientRect().top + window.scrollY - 12;
      window.scrollTo({ top, behavior: 'smooth' });
      setActiveTeamId(teamId);
    });
  };

  const pendingTeamScroll = useRef<Set<string> | null>(null);
  const addTeamAndShow = () => {
    const before = new Set(round.teams.map((team) => team.id));
    dispatch({ type: 'addTeam' });
    pendingTeamScroll.current = before;
  };
  useEffect(() => {
    const before = pendingTeamScroll.current;
    if (!before) return;
    const added = round.teams.find((team) => !before.has(team.id));
    if (!added) return;
    pendingTeamScroll.current = null;
    scrollToTeam(added.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round]);

  // From the overview: open that round and bring the player's card into view.
  const jumpToSlot = (index: number, slotId: string) => {
    setRoundIndex(index);
    setView('board');
    requestAnimationFrame(() => {
      const element = document.querySelector<HTMLElement>(`[data-slot-id="${slotId}"]`);
      if (!element) return;
      element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      element.classList.add('slot-flash');
      window.setTimeout(() => element.classList.remove('slot-flash'), 1400);
    });
  };

  const previousRound = roundIndex > 0 ? roster.rounds[roundIndex - 1] : null;
  const copyPreviousLineUp = () => {
    if (!previousRound) return;
    const used = lanes.some((lane) =>
      lane.slots.some((slot) => slot.player.trim() || slot.picks.length > 0 || slot.note.trim()),
    );
    if (
      used &&
      !window.confirm(
        `Replace ${round.name}'s groups and players with ${previousRound.name}'s? Picks in ${round.name} are cleared.`,
      )
    ) {
      return;
    }
    dispatch({ type: 'copyRound', roundId: round.id, fromRoundId: previousRound.id });
  };

  return (
    <div className={sidebarOpen ? 'shell shell-sidebar-open' : 'shell'}>
      <RosterSidebar
        open={sidebarOpen}
        onToggle={toggleSidebar}
        members={members}
        catalog={catalog}
        placements={placements}
        multiTeam={multiTeam}
        drag={drag}
        onManage={() => setShowClub(true)}
        teamTabs={round.teams.map((team, index) => ({
          id: team.id,
          label: team.name.trim() || `Team ${index + 1}`,
        }))}
        activeTeamId={view === 'board' ? activeTeamId : null}
        onSelectTeam={scrollToTeam}
        onAddTeam={teamCount < MAX_TEAMS ? addTeamAndShow : undefined}
      />
      <div className="app">
        <header className="app-header">
          <div className="brand">
            <span className="brand-name">Club Clash Picker</span>
            <input
              className="title-input"
              value={roster.title}
              onChange={(event) => dispatch({ type: 'setTitle', title: event.target.value })}
              placeholder="Team name"
              aria-label="Team name"
            />
          </div>
          <div className="header-actions">
            <button className="btn" onClick={toggleSidebar}>
              {sidebarOpen ? 'Hide roster' : 'Club roster'}
            </button>
            <button className="btn" onClick={() => setShowSettings(true)}>
              Settings
            </button>
            <button className="btn btn-ghost" onClick={startFresh}>
              New board
            </button>
            <button className="btn btn-primary" onClick={() => setShowShare(true)}>
              Share link
            </button>
          </div>
        </header>

        <LiveBar board={boardLive} club={clubLive} onLeaveBoard={() => session?.leave()} />

        {sharedBannerOpen && (
          <div className="notice notice-info">
            <div className="notice-body">
              You're viewing a shared board. Edits stay on this device until you share a link back.
            </div>
            <button className="btn btn-sm btn-ghost" onClick={() => setSharedBannerOpen(false)}>
              Got it
            </button>
          </div>
        )}

        {boot.catalogSource === 'bundled' && (
          <div className="notice notice-warn">
            <div className="notice-body">
              Couldn't reach the live uma list, so this is the copy bundled with the site. Very
              recent releases may be missing.
            </div>
          </div>
        )}

        {issues.length > 0 && (
          <div className="notice notice-error">
            <div className="notice-body">
              <strong>
                {issues.length === 1 ? '1 clash to sort out' : `${issues.length} clashes to sort out`}
              </strong>
              <ul>
                {issues.map((issue) => (
                  <li key={issue.slotId}>{issue.message}</li>
                ))}
              </ul>
            </div>
          </div>
        )}

        <RoundBar
          roster={roster}
          roundIndex={roundIndex}
          onSelect={setRoundIndex}
          view={boardView}
          onViewChange={setView}
          dispatch={dispatch}
        />

        {boardView === 'overview' ? (
          <RoundsOverview
            roster={roster}
            catalog={catalog}
            roundIndex={roundIndex}
            onJump={jumpToSlot}
          />
        ) : (
        <>
        <div className="meta-row">
          <span className="progress-pill">
            {filled} / {total} slots picked
          </span>
          {multiRound && roster.settings.lockAcrossRounds && (
            <span>Umas used in another round are locked</span>
          )}
          <span>
            {roster.settings.uniqueMode === 'character'
              ? 'One uma per character, alts included'
              : roster.settings.uniqueMode === 'outfit'
                ? 'One uma per outfit, alts allowed'
                : 'No unique-uma restriction'}
          </span>
          <span>Add more than one uma to a slot to mark it as undecided.</span>
          <span>Drag a card by its number to move it. Empty cards it lands on are removed.</span>
          {previousRound && (
            <button className="btn btn-sm btn-ghost" onClick={copyPreviousLineUp}>
              Copy line-up from {previousRound.name}
            </button>
          )}
        </div>

        <datalist id={MEMBER_LIST_ID}>
          {members
            .filter((member) => member.name.trim())
            .map((member) => (
              <option key={member.id} value={member.name} />
            ))}
        </datalist>

        {round.teams.map((team, teamIndex) => {
          const teamLanes = team.lanes;
          return (
            <section
              className={multiTeam ? 'team team-multi' : 'team'}
              key={team.id}
              ref={(element) => {
                if (element) teamElements.current.set(team.id, element);
                else teamElements.current.delete(team.id);
              }}
            >
              {multiTeam ? (
                <div className="team-header">
                  <input
                    className="team-name-input"
                    value={team.name}
                    onChange={(event) =>
                      dispatch({ type: 'setTeamName', teamId: team.id, name: event.target.value })
                    }
                    placeholder="Team name"
                    aria-label="Team name"
                  />
                  <span className="progress-pill">
                    {filledSlots(teamLanes)} / {totalSlots(teamLanes)}
                  </span>
                  <span className="team-hint">Uniques are counted separately for each team</span>
                  <CopyTeamImageButton
                    getTarget={() => teamElements.current.get(team.id) ?? null}
                    teamName={team.name}
                  />
                  {teamIndex > 0 && (
                    <button
                      className="btn btn-sm btn-ghost btn-danger"
                      onClick={() => {
                        // Removing a team removes it from every round.
                        const used = roster.rounds.some((other) =>
                          (other.teams[teamIndex]?.lanes ?? []).some((lane) =>
                            lane.slots.some((slot) => slot.player.trim() || slot.picks.length > 0),
                          ),
                        );
                        if (!used || window.confirm(`Remove ${team.name || 'this team'}?`)) {
                          dispatch({ type: 'removeTeam', teamId: team.id });
                        }
                      }}
                    >
                      Remove team
                    </button>
                  )}
                </div>
              ) : (
                <div className="team-header team-header-solo" data-capture-hide>
                  <CopyTeamImageButton
                    getTarget={() => teamElements.current.get(team.id) ?? null}
                    teamName={team.name}
                  />
                </div>
              )}
              <Board
                team={team}
                catalog={catalog}
                conflicts={conflictsByTeam.get(team.id)!}
                issueSlotIds={issueSlotIds}
                dispatch={dispatch}
                onOpenPicker={setPickerSlotId}
                drag={drag}
                membersByName={membersByName}
                memberListId={MEMBER_LIST_ID}
                previous={previous}
              />
            </section>
          );
        })}

        {teamCount < MAX_TEAMS && (
          <button className="btn add-team" onClick={() => dispatch({ type: 'addTeam' })}>
            + Add Team {teamCount + 1}
          </button>
        )}
        </>
        )}

        {openSlot && (
          <UmaPicker
            catalog={catalog}
            conflicts={conflictsByTeam.get(openSlot.team.id)!}
            slotId={openSlot.slot.id}
            slotLabel={
              (openSlot.slot.player.trim() || `${openSlot.lane.name} #${openSlot.index + 1}`) +
              (multiTeam ? ` (${openSlot.team.name})` : '')
            }
            favorites={membersByName.get(memberKey(openSlot.slot.player))?.favorites}
            laneTag={openSlot.lane.tag}
            selected={openSlot.slot.picks}
            onToggle={(cardId) =>
              dispatch(
                openSlot.slot.picks.includes(cardId)
                  ? { type: 'removePick', slotId: openSlot.slot.id, cardId }
                  : { type: 'addPick', slotId: openSlot.slot.id, cardId },
              )
            }
            onClose={() => setPickerSlotId(null)}
          />
        )}

        {showSettings && (
          <SettingsDialog
            roster={roster}
            roundIndex={roundIndex}
            dispatch={dispatch}
            onClose={() => setShowSettings(false)}
          />
        )}

        {showClub && (
          <ClubRosterDialog
            club={clubStore}
            live={
              clubSession
                ? {
                    roomId: clubLive.roomId,
                    linkedToBoard: boardLive.roomId != null && clubLive.roomId === boardClubRoom,
                    start: async () => {
                      await clubSession.create();
                    },
                    leave: () => clubSession.leave(),
                  }
                : undefined
            }
            catalog={catalog}
            namesOnBoard={namesOnBoard}
            onClose={() => setShowClub(false)}
          />
        )}

        {showShare && (
          <ShareDialog
            roster={roster}
            live={
              session
                ? {
                    boardRoomId: boardLive.roomId,
                    clubRoomId: clubLive.roomId,
                    start: async () => {
                      clearHash();
                      setSharedBannerOpen(false);
                      await session.create();
                    },
                    leave: () => session.leave(),
                  }
                : undefined
            }
            onClose={() => setShowShare(false)}
          />
        )}
      </div>
    </div>
  );
}
