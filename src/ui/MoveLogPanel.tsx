import React from 'react';
import { GameState, MoveClassification, PlayerId } from '../engine/types';

export type MoveLogFilter = 'ALL' | PlayerId;

interface MoveLogPanelProps {
  state: GameState;
  replayIndex: number | null;
  onSelectReplayIndex: (index: number | null) => void;
  playerFilter: MoveLogFilter;
  onChangePlayerFilter: (filter: MoveLogFilter) => void;
}

const CLASS_STYLE: Record<MoveClassification, { bg: string; color: string }> = {
  BRILLIANT: { bg: '#0e7490', color: '#cffafe' },
  BEST: { bg: '#047857', color: '#d1fae5' },
  GOOD: { bg: '#1e3a5f', color: '#dbeafe' },
  INACCURACY: { bg: '#854d0e', color: '#fef3c7' },
  MISTAKE: { bg: '#9a3412', color: '#ffedd5' },
  BLUNDER: { bg: '#7f1d1d', color: '#fee2e2' },
  DEBUG: { bg: '#4c1d95', color: '#ede9fe' },
};

export const MoveLogPanel: React.FC<MoveLogPanelProps> = ({
  state,
  replayIndex,
  onSelectReplayIndex,
  playerFilter,
  onChangePlayerFilter,
}) => {
  const filteredEntries = [...state.history]
    .reverse()
    .filter((entry) => playerFilter === 'ALL' || entry.player === playerFilter);

  return (
    <div className="sidebar-scroll">
      <div className="card">
        <div className="card-title">
          <span>Move Analyzer &amp; Time-Travel</span>
          <span className="mono">{state.history.length} moves</span>
        </div>

        {/* Player Filter Pills */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
          {(['ALL', 'P1', 'P2'] as MoveLogFilter[]).map((f) => (
            <button
              key={f}
              type="button"
              className={`btn btn-sm ${playerFilter === f ? 'btn-primary' : ''}`}
              onClick={() => onChangePlayerFilter(f)}
            >
              {f === 'ALL' ? 'All Moves' : `${f} Only`}
            </button>
          ))}
        </div>

        <div className="row-flex">
          <button
            type="button"
            className="btn btn-sm"
            disabled={state.history.length === 0}
            onClick={() => onSelectReplayIndex(-1)}
          >
            |◀ Start
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={
              state.history.length === 0 || (replayIndex !== null && replayIndex < 0)
            }
            onClick={() => {
              if (replayIndex === null) {
                onSelectReplayIndex(Math.max(-1, state.history.length - 2));
              } else {
                onSelectReplayIndex(Math.max(-1, replayIndex - 1));
              }
            }}
          >
            ◀ Prev
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={replayIndex === null}
            onClick={() => {
              if (replayIndex === null) return;
              if (replayIndex + 1 >= state.history.length - 1) {
                onSelectReplayIndex(null);
              } else {
                onSelectReplayIndex(replayIndex + 1);
              }
            }}
          >
            Next ▶
          </button>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={replayIndex === null}
            onClick={() => onSelectReplayIndex(null)}
          >
            Live ▶|
          </button>
        </div>
      </div>

      {filteredEntries.length === 0 ? (
        <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: 6 }}>
          {state.history.length === 0
            ? 'No moves recorded yet. Make a move to inspect tactical evaluations and replay snapshots.'
            : `No moves found for ${playerFilter}.`}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {filteredEntries.map((entry) => {
            const isSelected = replayIndex === entry.index;
            const cls = entry.analysis?.classification ?? 'GOOD';
            const style = CLASS_STYLE[cls];
            return (
              <button
                key={entry.index}
                type="button"
                onClick={() =>
                  onSelectReplayIndex(isSelected ? null : entry.index)
                }
                style={{
                  textAlign: 'left',
                  padding: 8,
                  borderRadius: 8,
                  border: `1px solid ${isSelected ? 'var(--accent-gold)' : 'var(--border-subtle)'}`,
                  background: isSelected ? '#2c1f08' : 'var(--bg-elevated)',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div
                  className="row-flex"
                  style={{ justifyContent: 'space-between', width: '100%' }}
                >
                  <span className="mono" style={{ fontWeight: 700, fontSize: 11 }}>
                    #{entry.turnNumber} {entry.player} · {entry.notation}
                  </span>
                  <span
                    style={{
                      background: style.bg,
                      color: style.color,
                      padding: '1px 6px',
                      borderRadius: 4,
                      fontSize: 10,
                      fontWeight: 800,
                    }}
                  >
                    {entry.analysis?.symbol} {cls}
                  </span>
                </div>

                {entry.analysis && (
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    {entry.analysis.summary}{' '}
                    {!entry.isDebug && (
                      <span className="mono" style={{ color: 'var(--text-muted)' }}>
                        (Δ {entry.analysis.evalDelta >= 0 ? '+' : ''}
                        {entry.analysis.evalDelta})
                      </span>
                    )}
                  </div>
                )}

                {entry.analysis && entry.analysis.heuristicNotes.length > 0 && (
                  <div style={{ fontSize: 10, color: '#93c5fd' }}>
                    {entry.analysis.heuristicNotes.join(' · ')}
                  </div>
                )}

                {entry.events.length > 0 && (
                  <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                    {entry.events.join(' · ')}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
