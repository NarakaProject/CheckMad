import React, { useState } from 'react';
import { algebraicToCoord, coordToAlgebraic } from '../engine/coords';
import { getLivingBankers, getTotalPlayerCoins } from '../engine/economy';
import {
  ALL_PIECE_TYPES,
  DebugAction,
  GameState,
  HOLY_PIECES,
  Piece,
  PieceType,
  PlayerId,
  StatusEffect,
} from '../engine/types';
import { BoardOverlays, TargetingMode } from './Board24x24';

interface DebugPanelProps {
  state: GameState;
  selectedPiece: Piece | null;
  overlays: BoardOverlays;
  onToggleOverlay: (key: keyof BoardOverlays) => void;
  targetingMode: TargetingMode;
  onSetTargetingMode: (mode: TargetingMode) => void;
  onDebugAction: (action: DebugAction) => void;
  onResetMatch: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onExportJson: () => string;
  onImportJson: (jsonText: string) => void;
}

export const DebugPanel: React.FC<DebugPanelProps> = ({
  state,
  selectedPiece,
  overlays,
  onToggleOverlay,
  targetingMode,
  onSetTargetingMode,
  onDebugAction,
  onResetMatch,
  onUndo,
  onRedo,
  onExportJson,
  onImportJson,
}) => {
  const [spawnOwner, setSpawnOwner] = useState<PlayerId>('P1');
  const [spawnType, setSpawnType] = useState<PieceType>('NINJA');
  const [spawnCoordStr, setSpawnCoordStr] = useState('L12');
  const [spawnCoins, setSpawnCoins] = useState(0);
  const [teleportCoordStr, setTeleportCoordStr] = useState('L12');
  const [coinInput, setCoinInput] = useState('2500');
  const [ecoTargetBankerId, setEcoTargetBankerId] = useState<string>('');
  const [ecoCustomAmount, setEcoCustomAmount] = useState<string>('5000');
  const [killInput, setKillInput] = useState('5');
  const [jsonBuffer, setJsonBuffer] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const p1Bankers = getLivingBankers(state.pieces, 'P1');
  const p2Bankers = getLivingBankers(state.pieces, 'P2');
  const allBankers = [...p1Bankers, ...p2Bankers];
  const resolvedEcoBanker =
    allBankers.find((b) => b.id === ecoTargetBankerId) ?? allBankers[0] ?? null;
  const p1TotalCoins = getTotalPlayerCoins(state.pieces, 'P1');
  const p2TotalCoins = getTotalPlayerCoins(state.pieces, 'P2');

  const handlePrepWizard = () => {
    const owner = state.currentPlayer;
    const bankers = owner === 'P1' ? p1Bankers : p2Bankers;
    const wizard = state.pieces.find((p) => p.owner === owner && p.type === 'WIZARD');
    if (bankers[0]) {
      onDebugAction({
        type: 'DEBUG_SET_BANKER_COINS',
        pieceId: bankers[0].id,
        coins: Math.max(bankers[0].coins ?? 0, 2500),
      });
    }
    if (wizard) {
      onDebugAction({
        type: 'DEBUG_SET_WIZARD_KILLS',
        pieceId: wizard.id,
        kills: Math.max(wizard.kills, 5),
      });
    }
  };

  const handlePrepSweep = () => {
    const owner = state.currentPlayer;
    const bankers = owner === 'P1' ? p1Bankers : p2Bankers;
    const behemoth = state.pieces.find((p) => p.owner === owner && p.type === 'BEHEMOTH');
    if (bankers[0]) {
      onDebugAction({
        type: 'DEBUG_SET_BANKER_COINS',
        pieceId: bankers[0].id,
        coins: Math.max(bankers[0].coins ?? 0, 5000),
      });
    }
    if (behemoth && behemoth.behemothPhase !== 'AWAKENED') {
      onDebugAction({
        type: 'DEBUG_TOGGLE_BEHEMOTH_PHASE',
        pieceId: behemoth.id,
        phase: 'AWAKENED',
      });
    }
  };

  const overlayItems: Array<{ key: keyof BoardOverlays; label: string }> = [
    { key: 'legalMoves', label: 'Legal Moves' },
    { key: 'attackRange', label: 'Attack Range' },
    { key: 'sniperLoS', label: 'Sniper LoS Rays' },
    { key: 'xrayMines', label: 'X-Ray Mines (P1 & P2)' },
    { key: 'aegisProtection', label: 'Aegis Protection Aura' },
    { key: 'threatenedPieces', label: 'Threatened Pieces' },
    { key: 'combatVfx', label: 'Combat VFX (Nuke & Behemoth)' },
  ];

  const handleSpawnByCoord = () => {
    const coord = algebraicToCoord(spawnCoordStr);
    if (!coord) {
      setLocalError(`Invalid square "${spawnCoordStr}". Use A1–X24.`);
      return;
    }
    setLocalError(null);
    onDebugAction({
      type: 'DEBUG_SPAWN_PIECE',
      owner: spawnOwner,
      pieceType: spawnType,
      pos: coord,
      coins: spawnCoins,
    });
  };

  const handleTeleportByCoord = () => {
    if (!selectedPiece) return;
    const coord = algebraicToCoord(teleportCoordStr);
    if (!coord) {
      setLocalError(`Invalid square "${teleportCoordStr}". Use A1–X24.`);
      return;
    }
    setLocalError(null);
    onDebugAction({
      type: 'DEBUG_TELEPORT_PIECE',
      pieceId: selectedPiece.id,
      to: coord,
    });
  };

  return (
    <div className="sidebar-scroll">
      {localError && <div className="error-banner">{localError}</div>}

      {/* Economy & Coin Dev Tools (Always accessible without selecting on board) */}
      <div className="card" style={{ borderColor: 'var(--accent-gold)' }}>
        <div className="card-title" style={{ color: '#fde68a' }}>
          <span>Economy &amp; Coins Dev Tools</span>
          <span className="mono">
            P1:{p1TotalCoins} · P2:{p2TotalCoins}
          </span>
        </div>

        {allBankers.length === 0 ? (
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            No living Bankers on the board. Spawn a BANKER below to inject coins.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {/* Individual Banker Controls */}
            {allBankers.map((b) => (
              <div
                key={b.id}
                style={{
                  padding: 6,
                  borderRadius: 6,
                  background: 'var(--bg-input)',
                  border: `1px solid ${b.owner === 'P1' ? 'var(--p1-bg)' : 'var(--p2-bg)'}`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div className="row-flex" style={{ justifyContent: 'space-between', fontSize: 11 }}>
                  <span className="mono" style={{ fontWeight: 700 }}>
                    {b.id} @ {coordToAlgebraic(b.pos)}
                  </span>
                  <strong style={{ color: '#fde68a' }}>{b.coins ?? 0} c</strong>
                </div>
                <div className="row-flex" style={{ flexWrap: 'wrap' }}>
                  {[-500, 500, 2500, 4000, 5000].map((delta) => (
                    <button
                      key={delta}
                      type="button"
                      className={`btn btn-sm ${delta > 0 ? 'btn-gold' : ''}`}
                      onClick={() =>
                        onDebugAction({
                          type: 'DEBUG_SET_BANKER_COINS',
                          pieceId: b.id,
                          coins: Math.max(0, (b.coins ?? 0) + delta),
                        })
                      }
                    >
                      {delta > 0 ? `+${delta}` : delta}
                    </button>
                  ))}
                </div>
              </div>
            ))}

            {/* Custom Direct Banker Set */}
            <div className="row-flex">
              <select
                className="select"
                value={resolvedEcoBanker?.id ?? ''}
                onChange={(e) => setEcoTargetBankerId(e.target.value)}
              >
                {allBankers.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.id} ({b.coins ?? 0}c)
                  </option>
                ))}
              </select>
              <input
                className="input mono"
                style={{ width: 84 }}
                type="number"
                min={0}
                value={ecoCustomAmount}
                onChange={(e) => setEcoCustomAmount(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  if (!resolvedEcoBanker) return;
                  onDebugAction({
                    type: 'DEBUG_SET_BANKER_COINS',
                    pieceId: resolvedEcoBanker.id,
                    coins: Math.max(0, Number(ecoCustomAmount) || 0),
                  });
                }}
              >
                Set
              </button>
            </div>

            {/* Bulk Player Economy Tools */}
            <div className="grid-2">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  onDebugAction({
                    type: 'DEBUG_SET_PLAYER_BANKERS_COINS',
                    target: 'P1',
                    mode: 'ADD',
                    coins: 5000,
                  })
                }
              >
                +5k All P1 Bankers
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  onDebugAction({
                    type: 'DEBUG_SET_PLAYER_BANKERS_COINS',
                    target: 'P2',
                    mode: 'ADD',
                    coins: 5000,
                  })
                }
              >
                +5k All P2 Bankers
              </button>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={() =>
                  onDebugAction({
                    type: 'DEBUG_SET_PLAYER_BANKERS_COINS',
                    target: 'ALL',
                    mode: 'SET',
                    coins: 0,
                  })
                }
              >
                Zero All Coins
              </button>
              <button
                type="button"
                className="btn btn-sm btn-gold"
                onClick={() =>
                  onDebugAction({
                    type: 'DEBUG_SET_PLAYER_BANKERS_COINS',
                    target: 'ALL',
                    mode: 'SET',
                    coins: 10000,
                  })
                }
              >
                10k All Bankers
              </button>
            </div>

            {/* 1-Click Ability Test Prep */}
            <div className="card-title" style={{ marginTop: 4 }}>
              Quick Scenario Presets ({state.currentPlayer})
            </div>
            <div className="grid-2">
              <button type="button" className="btn btn-sm" onClick={handlePrepWizard}>
                Prep Wizard (2.5k+5k)
              </button>
              <button type="button" className="btn btn-sm" onClick={handlePrepSweep}>
                Prep Behemoth (5k+Awk)
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  const bankers = state.currentPlayer === 'P1' ? p1Bankers : p2Bankers;
                  if (bankers[0]) {
                    onDebugAction({
                      type: 'DEBUG_SET_BANKER_COINS',
                      pieceId: bankers[0].id,
                      coins: Math.max(bankers[0].coins ?? 0, 4000),
                    });
                  }
                }}
              >
                Prep Nuke (4k)
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  const enemyBankers = state.currentPlayer === 'P1' ? p2Bankers : p1Bankers;
                  if (enemyBankers[0]) {
                    onDebugAction({
                      type: 'DEBUG_SET_BANKER_COINS',
                      pieceId: enemyBankers[0].id,
                      coins: 3500,
                    });
                  }
                }}
              >
                Enemy Banker 3.5k
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Board Overlay Toggles */}
      <div className="card">
        <div className="card-title">Board Overlays</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          {overlayItems.map((item) => (
            <label
              key={item.key}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                cursor: 'pointer',
                fontSize: 12,
              }}
            >
              <span>{item.label}</span>
              <input
                type="checkbox"
                checked={overlays[item.key]}
                onChange={() => onToggleOverlay(item.key)}
              />
            </label>
          ))}
        </div>
      </div>

      {/* Selected Piece State Manipulation */}
      <div className="card">
        <div className="card-title">
          <span>Selected Piece Sandbox</span>
          {selectedPiece && <span className="mono">{selectedPiece.type}</span>}
        </div>

        {!selectedPiece ? (
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Select a piece on the board to teleport, modify coins/kills/phase/status, or remove.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <div style={{ fontSize: 11 }} className="mono">
              {selectedPiece.id} · {selectedPiece.owner} @ {coordToAlgebraic(selectedPiece.pos)}
            </div>

            <div className="grid-2">
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() =>
                  onSetTargetingMode(
                    targetingMode.kind === 'DEBUG_TELEPORT'
                      ? { kind: 'NONE' }
                      : { kind: 'DEBUG_TELEPORT', pieceId: selectedPiece.id }
                  )
                }
              >
                {targetingMode.kind === 'DEBUG_TELEPORT'
                  ? 'Cancel Click TP'
                  : 'Click Board to TP'}
              </button>

              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  onDebugAction({
                    type: 'DEBUG_CHANGE_OWNER',
                    pieceId: selectedPiece.id,
                    newOwner: selectedPiece.owner === 'P1' ? 'P2' : 'P1',
                  })
                }
              >
                Flip Owner ({selectedPiece.owner === 'P1' ? '→P2' : '→P1'})
              </button>
            </div>

            <div className="row-flex">
              <input
                className="input mono"
                value={teleportCoordStr}
                onChange={(e) => setTeleportCoordStr(e.target.value)}
                placeholder="e.g. L12"
              />
              <button type="button" className="btn btn-sm" onClick={handleTeleportByCoord}>
                TP
              </button>
            </div>

            {selectedPiece.type === 'BANKER' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <div className="row-flex">
                  <input
                    className="input mono"
                    type="number"
                    min={0}
                    value={coinInput}
                    onChange={(e) => setCoinInput(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-sm btn-gold"
                    onClick={() =>
                      onDebugAction({
                        type: 'DEBUG_SET_BANKER_COINS',
                        pieceId: selectedPiece.id,
                        coins: Math.max(0, Number(coinInput) || 0),
                      })
                    }
                  >
                    Set Coins
                  </button>
                </div>
                <div className="row-flex">
                  {[500, 2500, 5000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      className="btn btn-sm"
                      onClick={() =>
                        onDebugAction({
                          type: 'DEBUG_SET_BANKER_COINS',
                          pieceId: selectedPiece.id,
                          coins: (selectedPiece.coins ?? 0) + amt,
                        })
                      }
                    >
                      +{amt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {selectedPiece.type === 'WIZARD' && (
              <div className="row-flex">
                <input
                  className="input mono"
                  type="number"
                  min={0}
                  value={killInput}
                  onChange={(e) => setKillInput(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-sm btn-gold"
                  onClick={() =>
                    onDebugAction({
                      type: 'DEBUG_SET_WIZARD_KILLS',
                      pieceId: selectedPiece.id,
                      kills: Math.max(0, Number(killInput) || 0),
                    })
                  }
                >
                  Set Kills
                </button>
              </div>
            )}

            {selectedPiece.type === 'BEHEMOTH' && (
              <button
                type="button"
                className="btn btn-sm btn-gold"
                onClick={() =>
                  onDebugAction({
                    type: 'DEBUG_TOGGLE_BEHEMOTH_PHASE',
                    pieceId: selectedPiece.id,
                  })
                }
              >
                Toggle Behemoth Phase ({selectedPiece.behemothPhase})
              </button>
            )}

            {selectedPiece.type === 'MIMIC' && (
              <div className="row-flex">
                <span style={{ fontSize: 11 }}>Moveset:</span>
                <select
                  className="select"
                  value={selectedPiece.mimicMoveset ?? 'MIMIC'}
                  onChange={(e) =>
                    onDebugAction({
                      type: 'DEBUG_SET_MIMIC_MOVESET',
                      pieceId: selectedPiece.id,
                      moveset: e.target.value as PieceType,
                    })
                  }
                >
                  {ALL_PIECE_TYPES.filter((t) => !HOLY_PIECES.has(t)).map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Status Effects */}
            <div className="grid-2">
              {(['EXHAUSTED', 'SHOCKED'] as StatusEffect[]).map((st) => {
                const has = selectedPiece.statusEffects.includes(st);
                return (
                  <button
                    key={st}
                    type="button"
                    className={`btn btn-sm ${has ? 'btn-danger' : ''}`}
                    onClick={() =>
                      onDebugAction({
                        type: has ? 'DEBUG_REMOVE_STATUS' : 'DEBUG_ADD_STATUS',
                        pieceId: selectedPiece.id,
                        status: st,
                      })
                    }
                  >
                    {has ? `− ${st}` : `+ ${st}`}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() =>
                onDebugAction({
                  type: 'DEBUG_REMOVE_PIECE',
                  pieceId: selectedPiece.id,
                })
              }
            >
              Remove Piece
            </button>
          </div>
        )}
      </div>

      {/* Spawn Piece */}
      <div className="card">
        <div className="card-title">Spawn Piece</div>
        <div className="grid-2">
          <select
            className="select"
            value={spawnOwner}
            onChange={(e) => setSpawnOwner(e.target.value as PlayerId)}
          >
            <option value="P1">Player 1</option>
            <option value="P2">Player 2</option>
          </select>
          <select
            className="select"
            value={spawnType}
            onChange={(e) => setSpawnType(e.target.value as PieceType)}
          >
            {ALL_PIECE_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        {spawnType === 'BANKER' && (
          <div className="row-flex">
            <span style={{ fontSize: 11 }}>Coins:</span>
            <input
              className="input mono"
              type="number"
              min={0}
              value={spawnCoins}
              onChange={(e) => setSpawnCoins(Math.max(0, Number(e.target.value) || 0))}
            />
          </div>
        )}

        <div className="row-flex">
          <input
            className="input mono"
            value={spawnCoordStr}
            onChange={(e) => setSpawnCoordStr(e.target.value)}
            placeholder="Square e.g. L12"
          />
          <button type="button" className="btn btn-sm" onClick={handleSpawnByCoord}>
            Spawn
          </button>
        </div>

        <button
          type="button"
          className="btn btn-sm btn-primary"
          onClick={() =>
            onSetTargetingMode(
              targetingMode.kind === 'DEBUG_SPAWN'
                ? { kind: 'NONE' }
                : {
                    kind: 'DEBUG_SPAWN',
                    owner: spawnOwner,
                    pieceType: spawnType,
                    coins: spawnCoins,
                  }
            )
          }
        >
          {targetingMode.kind === 'DEBUG_SPAWN'
            ? 'Cancel Click-to-Spawn'
            : 'Click Board to Spawn'}
        </button>
      </div>

      {/* Active Mines Inspector */}
      <div className="card">
        <div className="card-title">
          <span>Active Hidden Mines</span>
          <span className="mono">{state.mines.length}</span>
        </div>
        {state.mines.length === 0 ? (
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>No mines on board.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11 }}>
            {state.mines.map((m) => (
              <div key={m.id} className="row-flex" style={{ justifyContent: 'space-between' }}>
                <span className="mono">
                  {m.owner} @ {coordToAlgebraic(m.pos)}
                </span>
                <span style={{ color: 'var(--text-muted)' }}>Turn {m.plantedTurn}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Scenario Management & JSON I/O */}
      <div className="card">
        <div className="card-title">Scenario & JSON State</div>
        <div className="grid-2">
          <button
            type="button"
            className="btn btn-sm"
            disabled={state.history.length === 0}
            onClick={onUndo}
          >
            ↶ Undo
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={state.future.length === 0}
            onClick={onRedo}
          >
            ↷ Redo
          </button>
        </div>
        <button type="button" className="btn btn-sm btn-danger" onClick={onResetMatch}>
          Reset Match
        </button>

        <div className="grid-2">
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => setJsonBuffer(onExportJson())}
          >
            Export JSON
          </button>
          <button
            type="button"
            className="btn btn-sm btn-gold"
            disabled={!jsonBuffer.trim()}
            onClick={() => onImportJson(jsonBuffer)}
          >
            Import JSON
          </button>
        </div>

        <textarea
          className="textarea mono"
          rows={5}
          value={jsonBuffer}
          onChange={(e) => setJsonBuffer(e.target.value)}
          placeholder="Exported CheckMad match JSON appears here, or paste scenario JSON to import..."
        />
      </div>
    </div>
  );
};
