import type { SessionInfo } from '../sync/live/session';

interface LiveBarProps {
  board: SessionInfo;
  club: SessionInfo;
  onLeaveBoard: () => void;
}

function describe(info: SessionInfo): string {
  switch (info.status) {
    case 'connecting':
      return 'Connecting...';
    case 'offline':
      return info.unsent > 0
        ? `Offline. ${info.unsent} ${info.unsent === 1 ? 'edit' : 'edits'} will sync when you're back`
        : 'Offline. Reconnecting...';
    case 'missing':
      return "This live link doesn't work";
    case 'live':
      if (info.peers > 1) return `Live · ${info.peers} people here`;
      return 'Live';
  }
}

/** A thin strip under the header saying whether this board is syncing and who else is on it. */
export function LiveBar({ board, club, onLeaveBoard }: LiveBarProps) {
  if (!board.roomId && !club.roomId) return null;

  if (board.roomId && board.status === 'missing') {
    return (
      <div className="notice notice-error">
        <div className="notice-body">
          This live board link doesn't work. The room may have been deleted, or the link was cut
          off. You're editing a copy on this device only.
        </div>
        <button className="btn btn-sm" onClick={onLeaveBoard}>
          Work locally
        </button>
      </div>
    );
  }

  const tone = (info: SessionInfo) =>
    info.status === 'live' ? 'live-dot live-dot-on' : info.status === 'connecting' ? 'live-dot' : 'live-dot live-dot-off';

  return (
    <div className="live-bar" role="status">
      {board.roomId && (
        <span className="live-item">
          <span className={tone(board)} />
          <strong>Board</strong> {describe(board)}
        </span>
      )}
      {club.roomId && (
        <span className="live-item">
          <span className={tone(club)} />
          <strong>Club roster</strong> {club.status === 'missing' ? "link doesn't work" : describe({ ...club, peers: 1 })}
        </span>
      )}
      {board.roomId && (
        <span className="live-hint">Anyone with the live link can edit this board.</span>
      )}
    </div>
  );
}
