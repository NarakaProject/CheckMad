import React, { useEffect } from 'react';
import { computeMatchSummaryStats } from '../engine/analyzer';
import { GameSnapshot, MoveLogEntry, PlayerId } from '../engine/types';

interface VictoryModalProps {
  snapshot: GameSnapshot;
  history: readonly MoveLogEntry[];
  onAnalyzePlayer: (player: PlayerId, keyMoveIndex: number | null) => void;
  onStartReview: () => void;
  onViewBoard: () => void;
  onNewMatch: () => void;
}

export const VictoryModal: React.FC<VictoryModalProps> = ({
  snapshot,
  history,
  onAnalyzePlayer,
  onStartReview,
  onViewBoard,
  onNewMatch,
}) => {
  const stats = computeMatchSummaryStats(history, snapshot);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onViewBoard();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onViewBoard]);

  const titleText =
    snapshot.winner === 'DRAW'
      ? 'Match Drawn'
      : snapshot.winner === 'P1'
        ? 'Player 1 Wins!'
        : 'Player 2 Wins!';

  const reasonLabel = snapshot.winReason ?? 'COMPLETED';

  const statRows: Array<{
    label: string;
    color: string;
    p1Val: number;
    p2Val: number;
  }> = [
    { label: 'Total Moves', color: 'var(--text-primary)', p1Val: stats.P1.totalMoves, p2Val: stats.P2.totalMoves },
    { label: '!! Brilliant', color: '#22d3ee', p1Val: stats.P1.brilliant, p2Val: stats.P2.brilliant },
    { label: '! / ✓ Best & Good', color: '#34d399', p1Val: stats.P1.bestGood, p2Val: stats.P2.bestGood },
    { label: '?! Inaccuracy', color: '#fbbf24', p1Val: stats.P1.inaccuracy, p2Val: stats.P2.inaccuracy },
    { label: '? Mistake', color: '#fb923c', p1Val: stats.P1.mistake, p2Val: stats.P2.mistake },
    { label: '?? Blunder', color: '#f87171', p1Val: stats.P1.blunder, p2Val: stats.P2.blunder },
  ];

  return (
    <div
      className="victory-overlay"
      role="dialog"
      aria-modal="false"
      aria-labelledby="victory-modal-title"
    >
      <div className="victory-card">
        <div className="victory-header">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 22 }} aria-hidden="true">
                {snapshot.winner === 'DRAW' ? '🤝' : '🏆'}
              </span>
              <h2 id="victory-modal-title" style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>
                {titleText}
              </h2>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="badge badge-gold">by {reasonLabel}</span>
              <span className="badge mono">Turn {snapshot.turnNumber}</span>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-sm"
            onClick={onViewBoard}
            aria-label="Minimize result and view board"
            title="View Board (Esc)"
          >
            ✕
          </button>
        </div>

        {/* Player Cards */}
        <div className="victory-players">
          <div
            className={`victory-player-box ${snapshot.winner === 'P1' ? 'winner-p1' : ''}`}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ color: 'var(--p1-ring)' }}>Player 1</strong>
              {snapshot.winner === 'P1' && <span className="badge badge-gold">WINNER</span>}
            </div>
            <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
              {stats.P1.remainingPieces} pieces · {stats.P1.remainingCoins} c
            </div>
          </div>

          <div
            className={`victory-player-box ${snapshot.winner === 'P2' ? 'winner-p2' : ''}`}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ color: 'var(--p2-ring)' }}>Player 2</strong>
              {snapshot.winner === 'P2' && <span className="badge badge-gold">WINNER</span>}
            </div>
            <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
              {stats.P2.remainingPieces} pieces · {stats.P2.remainingCoins} c
            </div>
          </div>
        </div>

        {/* Move Analysis Breakdown Table */}
        <div className="victory-stats">
          {statRows.map((row) => (
            <div key={row.label} className="victory-stat-row">
              <strong className="mono" style={{ color: row.color, textAlign: 'left' }}>
                {row.p1Val}
              </strong>
              <span style={{ color: row.color, fontWeight: 600, fontSize: 12 }}>
                {row.label}
              </span>
              <strong className="mono" style={{ color: row.color, textAlign: 'right' }}>
                {row.p2Val}
              </strong>
            </div>
          ))}
        </div>

        {/* Per-Player Quick Analysis */}
        <div className="grid-2">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onAnalyzePlayer('P1', stats.P1.keyMoveIndex)}
          >
            📊 Analyze P1 Moves
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => onAnalyzePlayer('P2', stats.P2.keyMoveIndex)}
          >
            📊 Analyze P2 Moves
          </button>
        </div>

        {/* Footer Controls */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr 1fr',
            gap: 8,
            borderTop: '1px solid var(--border-subtle)',
            paddingTop: 10,
          }}
        >
          <button type="button" className="btn btn-gold" onClick={onStartReview}>
            ⏱ Review / Replay
          </button>
          <button type="button" className="btn" onClick={onViewBoard}>
            👁 View Board
          </button>
          <button type="button" className="btn btn-primary" onClick={onNewMatch}>
            ⚔ New Match
          </button>
        </div>
      </div>
    </div>
  );
};
