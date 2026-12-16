import type { Catalog } from '../data/catalog';
import type { Roster } from '../state/model';
import { overviewRows, type OverviewCell } from '../state/rounds';
import { Portrait } from './Portrait';

interface RoundsOverviewProps {
  roster: Roster;
  catalog: Catalog;
  roundIndex: number;
  /** Opens a round on the board and scrolls to that player's card. */
  onJump: (roundIndex: number, slotId: string) => void;
}

/** Who runs what in every round: one table per team, a row per player, a column per round. */
export function RoundsOverview({ roster, catalog, roundIndex, onJump }: RoundsOverviewProps) {
  const teams = roster.rounds[0].teams;
  const multiTeam = teams.length > 1;

  const renderCell = (cell: OverviewCell | null, index: number) => {
    if (!cell) {
      return (
        <td key={index} className="overview-cell overview-absent">
          Not playing
        </td>
      );
    }
    const cards = cell.picks.map((id) => catalog.byCardId.get(id)).filter((c) => c != null);
    return (
      <td key={index} className={index === roundIndex ? 'overview-cell overview-focus' : 'overview-cell'}>
        <button
          className="overview-jump"
          onClick={() => onJump(index, cell.slotId)}
          title={`Open ${roster.rounds[index].name} at ${cell.place}`}
        >
          {cards.length === 0 ? (
            <span className="overview-none">No pick</span>
          ) : cell.locked ? (
            <span className="overview-uma">
              <Portrait card={cards[0]} className="overview-portrait" />
              <span>
                {cards[0].characterName}
                {cards[0].type && cards[0].type !== 'Original' && (
                  <span className="overview-variant"> {cards[0].type}</span>
                )}
              </span>
            </span>
          ) : (
            <span className="overview-maybe">
              Maybe: {cards.map((card) => card.characterName).join(', ')}
            </span>
          )}
          <span className="overview-place">{cell.place}</span>
        </button>
      </td>
    );
  };

  return (
    <div className="overview">
      {teams.map((team, teamIndex) => {
        const rows = overviewRows(roster, teamIndex, roundIndex);
        return (
          <section className="overview-team" key={team.id}>
            {multiTeam && <h3 className="overview-team-name">{team.name || `Team ${teamIndex + 1}`}</h3>}
            {rows.length === 0 ? (
              <p className="overview-empty">No players named on this team yet.</p>
            ) : (
              <div className="overview-scroll">
                <table className="overview-table">
                  <thead>
                    <tr>
                      <th>Player</th>
                      {roster.rounds.map((round, index) => (
                        <th key={round.id} className={index === roundIndex ? 'overview-focus' : ''}>
                          {round.name || `Round ${index + 1}`}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.name}>
                        <th scope="row">{row.name}</th>
                        {row.cells.map(renderCell)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
      <p className="field-help">Click a cell to open that round on the board.</p>
    </div>
  );
}
