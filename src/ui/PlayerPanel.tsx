import React, { useState } from 'react';
import {
  BalanceConfig,
  DEFAULT_BALANCE_CONFIG,
  PIECE_LABELS,
} from '../config/balanceConfig';
import { coordToAlgebraic } from '../engine/coords';
import { getLivingBankers, getTotalPlayerCoins } from '../engine/economy';
import { getRescueActionSummaries } from '../engine/engine';
import {
  canGodzillaSweepResolveCheck,
  canNukeResolveCheck,
  canUseTeleporterExtraction,
  canWizardRevive,
  getEligibleRevivePieces,
  getGamblerAllInTargets,
  getGamblerWagerDashTargets,
  getGodzillaSweepAffectedSquares,
  getSaboteurPlantTargets,
  getSniperShootTargets,
  getWizardReviveSquares,
  isKingInCheck,
  isPieceExhausted,
} from '../engine/rules';
import {
  Coord,
  GameSnapshot,
  GodzillaSweepDirection,
  Piece,
  PlayerAction,
  PromotionPieceType,
} from '../engine/types';
import { TargetingMode } from './Board24x24';

interface PlayerPanelProps {
  snapshot: GameSnapshot;
  selectedPiece: Piece | null;
  selectedBankerId: string | null;
  onSelectBanker: (bankerId: string) => void;
  targetingMode: TargetingMode;
  onSetTargetingMode: (mode: TargetingMode) => void;
  onExecuteAction: (action: PlayerAction) => void;
  pendingPromotion: { pieceId: string; to: Coord } | null;
  onConfirmPromotion: (promotion: PromotionPieceType) => void;
  onCancelPromotion: () => void;
  pendingSeizure: { pieceId: string; to: Coord; seizedCoins: number } | null;
  onConfirmSeizure: (bankerId: string) => void;
  onCancelSeizure: () => void;
  onPreviewSquares: (squares: Coord[]) => void;
  isReplay: boolean;
  config?: BalanceConfig;
}

export const PlayerPanel: React.FC<PlayerPanelProps> = ({
  snapshot,
  selectedPiece,
  selectedBankerId,
  onSelectBanker,
  targetingMode,
  onSetTargetingMode,
  onExecuteAction,
  pendingPromotion,
  onConfirmPromotion,
  onCancelPromotion,
  pendingSeizure,
  onConfirmSeizure,
  onCancelSeizure,
  onPreviewSquares,
  isReplay,
  config = DEFAULT_BALANCE_CONFIG,
}) => {
  const [confirmResign, setConfirmResign] = useState(false);

  const p1Count = snapshot.pieces.filter((p) => p.owner === 'P1').length;
  const p2Count = snapshot.pieces.filter((p) => p.owner === 'P2').length;
  const p1Coins = getTotalPlayerCoins(snapshot.pieces, 'P1');
  const p2Coins = getTotalPlayerCoins(snapshot.pieces, 'P2');
  const p1Check = isKingInCheck(snapshot.pieces, 'P1', config);
  const p2Check = isKingInCheck(snapshot.pieces, 'P2', config);
  const rescueSummaries =
    snapshot.inCheck === snapshot.currentPlayer && !snapshot.gameOver
      ? getRescueActionSummaries(snapshot, snapshot.currentPlayer, config)
      : [];

  const currentBankers = getLivingBankers(snapshot.pieces, snapshot.currentPlayer);
  const activeBanker =
    currentBankers.find((b) => b.id === selectedBankerId) ?? currentBankers[0] ?? null;

  const canAfford = (cost: number): boolean =>
    Boolean(activeBanker && (activeBanker.coins ?? 0) >= cost);

  const isOwnTurnPiece =
    selectedPiece &&
    selectedPiece.owner === snapshot.currentPlayer &&
    !isReplay &&
    !snapshot.gameOver &&
    !snapshot.winner;

  const ownMinesCount = snapshot.mines.filter(
    (m) => m.owner === snapshot.currentPlayer
  ).length;

  return (
    <aside className="sidebar" aria-label="Player Controls and Piece Inspector">
      {/* Match & Player Summary */}
      <div className="card">
        <div className="card-title">
          <span>Match Status</span>
          <span className="mono">Turn {snapshot.turnNumber}</span>
        </div>

        <div className="grid-2">
          <div
            style={{
              padding: 6,
              borderRadius: 6,
              border: `1px solid ${snapshot.currentPlayer === 'P1' ? 'var(--p1-color)' : 'var(--border-subtle)'}`,
              background: snapshot.currentPlayer === 'P1' ? 'var(--p1-bg)' : 'var(--bg-input)',
            }}
          >
            <div style={{ fontWeight: 700, color: 'var(--p1-ring)' }}>
              Player 1 (Bottom){' '}
              {snapshot.gameOver
                ? snapshot.winner === 'P1'
                  ? '🏆 WINNER'
                  : snapshot.winner === 'P2'
                    ? snapshot.winReason === 'CHECKMATE'
                      ? '✖ CHECKMATED'
                      : '🏳 LOST'
                    : 'DRAW'
                : p1Check
                  ? '⚠ CHECK'
                  : ''}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
              Pieces: <strong>{p1Count}</strong> · Coins: <strong>{p1Coins}</strong>
            </div>
          </div>

          <div
            style={{
              padding: 6,
              borderRadius: 6,
              border: `1px solid ${snapshot.currentPlayer === 'P2' ? 'var(--p2-color)' : 'var(--border-subtle)'}`,
              background: snapshot.currentPlayer === 'P2' ? 'var(--p2-bg)' : 'var(--bg-input)',
            }}
          >
            <div style={{ fontWeight: 700, color: 'var(--p2-ring)' }}>
              Player 2 (Top){' '}
              {snapshot.gameOver
                ? snapshot.winner === 'P2'
                  ? '🏆 WINNER'
                  : snapshot.winner === 'P1'
                    ? snapshot.winReason === 'CHECKMATE'
                      ? '✖ CHECKMATED'
                      : '🏳 LOST'
                    : 'DRAW'
                : p2Check
                  ? '⚠ CHECK'
                  : ''}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
              Pieces: <strong>{p2Count}</strong> · Coins: <strong>{p2Coins}</strong>
            </div>
          </div>
        </div>

        {snapshot.inCheck && !snapshot.gameOver && (
          <div className="error-banner" style={{ fontSize: 11, padding: '6px 8px' }}>
            <div>
              ⚠ <strong>{snapshot.inCheck} IN CHECK:</strong> Only moves or abilities that rescue
              the King are legal.
            </div>
            {rescueSummaries.length > 0 && (
              <div style={{ marginTop: 4, color: '#fde68a' }}>
                Rescue options ({rescueSummaries.length}):{' '}
                <span className="mono">
                  {rescueSummaries.slice(0, 4).join(', ')}
                  {rescueSummaries.length > 4 ? `, +${rescueSummaries.length - 4} more` : ''}
                </span>
              </div>
            )}
          </div>
        )}

        {snapshot.gameOver && (
          <div
            style={{
              padding: 8,
              borderRadius: 6,
              background: '#3b2005',
              border: '1px solid var(--accent-gold)',
              color: '#fde68a',
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            🏆{' '}
            {snapshot.winner === 'DRAW'
              ? `DRAW BY ${snapshot.winReason}`
              : `${snapshot.winner} WINS BY ${snapshot.winReason}`}
          </div>
        )}

        {!snapshot.gameOver && !isReplay && (
          <div className="row-flex" style={{ justifyContent: 'flex-end' }}>
            {!confirmResign ? (
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={() => setConfirmResign(true)}
              >
                🏳 Resign ({snapshot.currentPlayer})
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={() => {
                    setConfirmResign(false);
                    onExecuteAction({ type: 'RESIGN' });
                  }}
                >
                  Confirm {snapshot.currentPlayer} Resign
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setConfirmResign(false)}
                >
                  Cancel
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Pawn Promotion Modal/Card */}
      {pendingPromotion && (
        <div className="card" style={{ borderColor: 'var(--accent-gold)' }}>
          <div className="card-title" style={{ color: '#fde68a' }}>
            Pawn Promotion ({coordToAlgebraic(pendingPromotion.to)})
          </div>
          <div className="grid-2">
            {(['QUEEN', 'ROOK', 'BISHOP', 'KNIGHT'] as PromotionPieceType[]).map((pt) => (
              <button
                key={pt}
                type="button"
                className="btn btn-gold btn-sm"
                onClick={() => onConfirmPromotion(pt)}
              >
                {pt}
              </button>
            ))}
          </div>
          <button type="button" className="btn btn-sm" onClick={onCancelPromotion}>
            Cancel Move
          </button>
        </div>
      )}

      {/* Lawyer Asset Seizure Target Picker (when >= 2 living Bankers) */}
      {pendingSeizure && (
        <div className="card" style={{ borderColor: 'var(--accent-gold)' }}>
          <div className="card-title" style={{ color: '#fde68a' }}>
            Lawyer Seizure: Direct {pendingSeizure.seizedCoins} Coins
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
            Choose which living Banker receives the seized coins:
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {currentBankers.map((b, idx) => (
              <button
                key={b.id}
                type="button"
                className="btn btn-gold btn-sm"
                style={{ justifyContent: 'space-between' }}
                onClick={() => onConfirmSeizure(b.id)}
              >
                <span className="mono">
                  Banker {idx + 1}: {b.id} @ {coordToAlgebraic(b.pos)}
                </span>
                <strong>{b.coins ?? 0} → {(b.coins ?? 0) + pendingSeizure.seizedCoins} c</strong>
              </button>
            ))}
          </div>
          <button type="button" className="btn btn-sm" onClick={onCancelSeizure}>
            Cancel Capture
          </button>
        </div>
      )}

      {/* Funding Banker Wallets */}
      <div className="card">
        <div className="card-title">
          <span>{snapshot.currentPlayer} Banker Wallets</span>
          <span className="mono">{currentBankers.length} alive</span>
        </div>
        {currentBankers.length === 0 ? (
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            No living Bankers for {snapshot.currentPlayer}. Coin abilities unavailable.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {currentBankers.map((b) => {
              const isSelected = activeBanker?.id === b.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  className={`btn btn-sm ${isSelected ? 'btn-gold' : ''}`}
                  style={{ justifyContent: 'space-between' }}
                  onClick={() => onSelectBanker(b.id)}
                >
                  <span className="mono">
                    {b.id} @ {coordToAlgebraic(b.pos)}
                  </span>
                  <strong>{b.coins ?? 0} c</strong>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Selected Piece Inspector & Special Abilities */}
      <div className="card">
        <div className="card-title">
          <span>Selected Piece</span>
          {selectedPiece && (
            <span className={`badge ${selectedPiece.owner === 'P1' ? 'badge-p1' : 'badge-p2'}`}>
              {selectedPiece.owner}
            </span>
          )}
        </div>

        {!selectedPiece ? (
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Click any piece on the 24×24 board to inspect stats, legal moves, and abilities.
          </div>
        ) : (
          <>
            <div>
              <div style={{ fontWeight: 800, fontSize: 14 }}>
                {PIECE_LABELS[selectedPiece.type].name}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                {PIECE_LABELS[selectedPiece.type].role}
              </div>
            </div>

            <div className="grid-2" style={{ fontSize: 11 }}>
              <div>
                ID: <span className="mono">{selectedPiece.id}</span>
              </div>
              <div>
                Square: <strong className="mono">{coordToAlgebraic(selectedPiece.pos)}</strong>
              </div>
              <div>
                Kills: <strong>{selectedPiece.kills}</strong>
              </div>
              <div>
                Status:{' '}
                <strong>
                  {selectedPiece.statusEffects.length > 0
                    ? selectedPiece.statusEffects.join(', ')
                    : 'Normal'}
                </strong>
              </div>
              {selectedPiece.type === 'BANKER' && (
                <div>
                  Wallet: <strong>{selectedPiece.coins ?? 0} coins</strong>
                </div>
              )}
              {selectedPiece.type === 'GODZILLA' && (
                <div>
                  Phase: <strong>{selectedPiece.godzillaPhase}</strong>
                </div>
              )}
              {selectedPiece.type === 'MIMIC' && (
                <div>
                  Moveset: <strong>{selectedPiece.mimicMoveset ?? 'MIMIC'}</strong>
                </div>
              )}
            </div>

            {/* Active Ability Controls */}
            {isOwnTurnPiece && !isPieceExhausted(selectedPiece) && (
              <div
                style={{
                  borderTop: '1px solid var(--border-subtle)',
                  paddingTop: 8,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div className="card-title">Special Abilities</div>

                {targetingMode.kind !== 'NONE' && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onSetTargetingMode({ kind: 'NONE' })}
                  >
                    Cancel Targeting
                  </button>
                )}

                {selectedPiece.type === 'SNIPER' && (() => {
                  const targets = getSniperShootTargets(selectedPiece, snapshot.pieces, config);
                  return (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={targets.length === 0}
                      onClick={() =>
                        onSetTargetingMode({
                          kind: 'SNIPER_SHOOT',
                          pieceId: selectedPiece.id,
                          targetCoords: targets.map((t) => t.pos),
                        })
                      }
                    >
                      ⌖ Shoot LoS ({targets.length} blockers)
                    </button>
                  );
                })()}

                {selectedPiece.type === 'TELEPORTER' && (() => {
                  const check = canUseTeleporterExtraction(
                    selectedPiece,
                    snapshot.pieces,
                    config
                  );
                  return (
                    <>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={!check.eligible}
                        onClick={() =>
                          onExecuteAction({
                            type: 'TELEPORTER_EXTRACT',
                            pieceId: selectedPiece.id,
                          })
                        }
                      >
                        ⇄ Emergency Extraction{' '}
                        {check.landing ? `→ ${coordToAlgebraic(check.landing)}` : ''}
                      </button>
                      {!check.eligible && (
                        <span style={{ fontSize: 11, color: '#fca5a5' }}>{check.reason}</span>
                      )}
                    </>
                  );
                })()}

                {selectedPiece.type === 'WIZARD' && (() => {
                  const check = canWizardRevive(
                    selectedPiece,
                    snapshot.pieces,
                    snapshot.graveyard,
                    config
                  );
                  const eligibleDead = getEligibleRevivePieces(
                    selectedPiece.owner,
                    snapshot.graveyard
                  );
                  const squares = getWizardReviveSquares(selectedPiece, snapshot.pieces, config);
                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                        Necromancy: {selectedPiece.kills}/{config.wizardMinKills} kills ·{' '}
                        {config.wizardNecromancyCost} coins
                      </span>
                      {!check.eligible ? (
                        <span style={{ fontSize: 11, color: '#fca5a5' }}>{check.reason}</span>
                      ) : (
                        eligibleDead.map((dead) => (
                          <button
                            key={dead.id}
                            type="button"
                            className="btn btn-gold btn-sm"
                            onClick={() =>
                              onSetTargetingMode({
                                kind: 'WIZARD_REVIVE',
                                pieceId: selectedPiece.id,
                                deadPieceId: dead.id,
                                targetCoords: squares,
                              })
                            }
                          >
                            ✦ Revive {dead.type} ({dead.id})
                          </button>
                        ))
                      )}
                    </div>
                  );
                })()}

                {selectedPiece.type === 'NUKE' && (() => {
                  const resolvesCheck = canNukeResolveCheck(
                    selectedPiece,
                    snapshot.pieces,
                    config
                  );
                  return (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={!canAfford(config.nuclearBombCost) || !resolvesCheck}
                      title={
                        resolvesCheck
                          ? undefined
                          : 'Does not resolve Check on your King'
                      }
                      onClick={() => {
                        if (!activeBanker) return;
                        onExecuteAction({
                          type: 'NUKE_DETONATE',
                          pieceId: selectedPiece.id,
                          bankerId: activeBanker.id,
                        });
                      }}
                    >
                      ☢ Detonate 5×5 ({config.nuclearBombCost} c)
                    </button>
                  );
                })()}

                {selectedPiece.type === 'GODZILLA' && (
                  <>
                    {selectedPiece.godzillaPhase === 'EGGS' ? (
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        EGGS phase: Expose to Nuclear Bomb blast to awaken!
                      </span>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                        <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                          Atomic Line Sweep ({config.godzillaSweepCost} c) — Choose 1 Direction:
                        </span>
                        <div className="grid-2">
                          {(
                            [
                              { dir: 'UP', label: '↑ Up' },
                              { dir: 'DOWN', label: '↓ Down' },
                              { dir: 'LEFT', label: '← Left' },
                              { dir: 'RIGHT', label: '→ Right' },
                            ] as Array<{ dir: GodzillaSweepDirection; label: string }>
                          ).map(({ dir, label }) => {
                            const preview = getGodzillaSweepAffectedSquares(
                              selectedPiece,
                              dir,
                              snapshot.pieces,
                              config
                            );
                            const resolvesCheck = canGodzillaSweepResolveCheck(
                              selectedPiece,
                              dir,
                              snapshot.pieces,
                              config
                            );
                            return (
                              <button
                                key={dir}
                                type="button"
                                className="btn btn-danger btn-sm"
                                disabled={!canAfford(config.godzillaSweepCost) || !resolvesCheck}
                                title={
                                  resolvesCheck
                                    ? undefined
                                    : 'Does not resolve Check on your King'
                                }
                                onMouseEnter={() => onPreviewSquares(preview.affectedCoords)}
                                onMouseLeave={() => onPreviewSquares([])}
                                onFocus={() => onPreviewSquares(preview.affectedCoords)}
                                onBlur={() => onPreviewSquares([])}
                                onClick={() => {
                                  if (!activeBanker) return;
                                  onPreviewSquares([]);
                                  onExecuteAction({
                                    type: 'GODZILLA_SWEEP',
                                    pieceId: selectedPiece.id,
                                    direction: dir,
                                    bankerId: activeBanker.id,
                                  });
                                }}
                              >
                                ⚡ {label}
                              </button>
                            );
                          })}
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={!canAfford(config.godzillaSweepCost)}
                          onClick={() => {
                            const allRays = (
                              ['UP', 'DOWN', 'LEFT', 'RIGHT'] as GodzillaSweepDirection[]
                            )
                              .filter((d) =>
                                canGodzillaSweepResolveCheck(
                                  selectedPiece,
                                  d,
                                  snapshot.pieces,
                                  config
                                )
                              )
                              .flatMap(
                                (d) =>
                                  getGodzillaSweepAffectedSquares(
                                    selectedPiece,
                                    d,
                                    snapshot.pieces,
                                    config
                                  ).affectedCoords
                              );
                            onPreviewSquares([]);
                            onSetTargetingMode({
                              kind: 'GODZILLA_SWEEP',
                              pieceId: selectedPiece.id,
                              targetCoords: allRays,
                            });
                          }}
                        >
                          🎯 Pick Direction on Board
                        </button>
                      </div>
                    )}
                  </>
                )}

                {selectedPiece.type === 'GAMBLER' && (
                  <div className="grid-2">
                    <button
                      type="button"
                      className="btn btn-gold btn-sm"
                      disabled={!canAfford(config.gamblerDashCost)}
                      onClick={() => {
                        const targets = getGamblerWagerDashTargets(
                          selectedPiece,
                          snapshot.pieces,
                          config
                        );
                        onSetTargetingMode({
                          kind: 'GAMBLER_WAGER_DASH',
                          pieceId: selectedPiece.id,
                          targetCoords: targets.map((t) => t.coord),
                        });
                      }}
                    >
                      🎲 Dash ({config.gamblerDashCost}c)
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={!canAfford(config.gamblerAllInCost)}
                      onClick={() => {
                        const targets = getGamblerAllInTargets(
                          selectedPiece,
                          snapshot.pieces,
                          config
                        );
                        onSetTargetingMode({
                          kind: 'GAMBLER_ALL_IN',
                          pieceId: selectedPiece.id,
                          targetCoords: targets.map((t) => t.coord),
                        });
                      }}
                    >
                      💥 All-In ({config.gamblerAllInCost}c)
                    </button>
                  </div>
                )}

                {selectedPiece.type === 'SABOTEUR' && (() => {
                  const ownMines = snapshot.mines
                    .filter((m) => m.owner === selectedPiece.owner)
                    .map((m) => m.pos);
                  const targets = getSaboteurPlantTargets(
                    selectedPiece,
                    snapshot.pieces,
                    ownMines,
                    config
                  );
                  return (
                    <button
                      type="button"
                      className="btn btn-gold btn-sm"
                      disabled={!canAfford(config.saboteurMineCost) || targets.length === 0}
                      onClick={() =>
                        onSetTargetingMode({
                          kind: 'SABOTEUR_PLANT_MINE',
                          pieceId: selectedPiece.id,
                          targetCoords: targets,
                        })
                      }
                    >
                      💣 Plant Mine ({config.saboteurMineCost}c) [{ownMinesCount}/
                      {config.saboteurMaxMines}]
                    </button>
                  );
                })()}
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
};
