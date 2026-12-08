import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_BALANCE_CONFIG, PIECE_LABELS } from './config/balanceConfig';
import { sameCoord } from './engine/coords';
import { getLivingBankers } from './engine/economy';
import {
  createInitialGameState,
  dispatchAction,
  dispatchDebugAction,
  exportMatchJson,
  getSnapshotAtHistoryIndex,
  importMatchJson,
  redoMove,
  undoMove,
} from './engine/engine';
import {
  getBehemothSweepAffectedSquares,
  getBehemothSweepDirectionFromTarget,
  getLegalMoves,
  getNuclearBlastAffectedSquares,
  isKingInCheck,
  isSquareProtectedByAegis,
} from './engine/rules';
import {
  Coord,
  DebugAction,
  GameState,
  PlayerAction,
  PlayerId,
  PromotionPieceType,
} from './engine/types';
import {
  Board24x24,
  BoardOverlays,
  CombatVfxState,
  TargetingMode,
} from './ui/Board24x24';
import { DebugPanel } from './ui/DebugPanel';
import { MoveLogFilter, MoveLogPanel } from './ui/MoveLogPanel';
import { PlayerPanel } from './ui/PlayerPanel';
import { VictoryModal } from './ui/VictoryModal';

type RightTab = 'DEBUG' | 'ANALYZER' | 'LEDGER';
type MobileTab = 'PLAYER' | RightTab;

export const App: React.FC = () => {
  const [gameState, setGameState] = useState<GameState>(() => createInitialGameState());
  const [selectedPieceId, setSelectedPieceId] = useState<string | null>(null);
  const [selectedBankerId, setSelectedBankerId] = useState<string | null>(null);
  const [targetingMode, setTargetingMode] = useState<TargetingMode>({ kind: 'NONE' });
  const [pendingPromotion, setPendingPromotion] = useState<{
    pieceId: string;
    to: Coord;
  } | null>(null);
  const [pendingSeizure, setPendingSeizure] = useState<{
    pieceId: string;
    to: Coord;
    seizedCoins: number;
  } | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [lastEvents, setLastEvents] = useState<string[]>([]);
  const [rightOpen, setRightOpen] = useState<boolean>(true);
  const [rightTab, setRightTab] = useState<RightTab>('DEBUG');
  const [mobileTab, setMobileTab] = useState<MobileTab>('PLAYER');
  const [replayIndex, setReplayIndex] = useState<number | null>(null);
  const [victoryModalDismissed, setVictoryModalDismissed] = useState<boolean>(false);
  const [moveLogFilter, setMoveLogFilter] = useState<MoveLogFilter>('ALL');
  const [overlays, setOverlays] = useState<BoardOverlays>({
    legalMoves: true,
    attackRange: false,
    sniperLoS: false,
    xrayMines: false,
    aegisProtection: false,
    threatenedPieces: false,
    combatVfx: true,
  });
  const [abilityPreviewSquares, setAbilityPreviewSquares] = useState<Coord[]>([]);
  const [combatVfx, setCombatVfx] = useState<CombatVfxState | null>(null);
  const vfxTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (vfxTimerRef.current !== null) window.clearTimeout(vfxTimerRef.current);
    };
  }, []);

  const triggerCombatVfx = (vfx: CombatVfxState) => {
    if (vfxTimerRef.current !== null) window.clearTimeout(vfxTimerRef.current);
    setCombatVfx(vfx);
    vfxTimerRef.current = window.setTimeout(() => {
      setCombatVfx(null);
      vfxTimerRef.current = null;
    }, 2200);
  };

  const config = DEFAULT_BALANCE_CONFIG;
  const isReplay = replayIndex !== null;

  const activeSnapshot = useMemo(
    () => getSnapshotAtHistoryIndex(gameState, replayIndex),
    [gameState, replayIndex]
  );

  const selectedPiece = useMemo(
    () => activeSnapshot.pieces.find((p) => p.id === selectedPieceId) ?? null,
    [activeSnapshot.pieces, selectedPieceId]
  );

  const legalMoves = useMemo(() => {
    if (!selectedPiece) return [];
    if (selectedPiece.owner !== activeSnapshot.currentPlayer && !overlays.legalMoves) {
      return [];
    }
    return getLegalMoves(selectedPiece, activeSnapshot.pieces, config);
  }, [selectedPiece, activeSnapshot.pieces, activeSnapshot.currentPlayer, overlays.legalMoves, config]);

  const abilityDangerSquares = useMemo(() => {
    if (!selectedPiece || isReplay) return [];
    if (selectedPiece.type === 'NUKE' && selectedPiece.owner === activeSnapshot.currentPlayer) {
      return getNuclearBlastAffectedSquares(selectedPiece.pos, config);
    }
    return [];
  }, [selectedPiece, activeSnapshot.currentPlayer, isReplay, config]);

  const currentBankers = useMemo(
    () => getLivingBankers(gameState.pieces, gameState.currentPlayer),
    [gameState.pieces, gameState.currentPlayer]
  );

  const activeBanker =
    currentBankers.find((b) => b.id === selectedBankerId) ?? currentBankers[0] ?? null;

  const handleExecuteAction = (action: PlayerAction) => {
    if (isReplay) {
      setErrorBanner('Exit Replay Mode before executing moves.');
      return;
    }
    const prevPieces = gameState.pieces;
    const actingPiece =
      'pieceId' in action ? prevPieces.find((p) => p.id === action.pieceId) : undefined;

    const res = dispatchAction(gameState, action, config);
    if (!res.ok) {
      setErrorBanner(res.error ?? 'Action failed.');
      return;
    }

    if (actingPiece && action.type === 'NUKE_DETONATE') {
      const blastSquares = getNuclearBlastAffectedSquares(actingPiece.pos, config);
      const afterIds = new Set(res.state.pieces.map((p) => p.id));
      const burnedCoords: Array<{ coord: Coord; label: string }> = [];
      const savedCoords: Array<{ coord: Coord; label: string }> = [];
      const awakenedCoords: Coord[] = [];

      for (const sq of blastSquares) {
        const beforePiece = prevPieces.find((p) => sameCoord(p.pos, sq));
        if (!beforePiece) continue;
        if (!afterIds.has(beforePiece.id)) {
          burnedCoords.push({
            coord: sq,
            label: `${beforePiece.owner} ${PIECE_LABELS[beforePiece.type].name}`,
          });
        } else if (beforePiece.type === 'BEHEMOTH') {
          awakenedCoords.push(sq);
        } else if (isSquareProtectedByAegis(prevPieces, sq, config)) {
          savedCoords.push({
            coord: sq,
            label: `${beforePiece.owner} ${PIECE_LABELS[beforePiece.type].name}`,
          });
        }
      }

      triggerCombatVfx({
        id: Date.now(),
        kind: 'NUKE',
        origin: actingPiece.pos,
        affectedCoords: blastSquares,
        burnedCoords,
        blockedCoords: [],
        savedCoords,
        awakenedCoords,
      });
    } else if (actingPiece && action.type === 'BEHEMOTH_SWEEP') {
      const sweep = getBehemothSweepAffectedSquares(
        actingPiece,
        action.direction,
        prevPieces,
        config
      );
      triggerCombatVfx({
        id: Date.now(),
        kind: 'BEHEMOTH_SWEEP',
        origin: actingPiece.pos,
        affectedCoords: sweep.affectedCoords,
        burnedCoords: sweep.killedPieces.map((p) => ({
          coord: p.pos,
          label: `${p.owner} ${PIECE_LABELS[p.type].name}`,
        })),
        blockedCoords: sweep.blockedByAegis.map((a) => a.pos),
        savedCoords: sweep.protectedPieces.map((p) => ({
          coord: p.pos,
          label: `${p.owner} ${PIECE_LABELS[p.type].name}`,
        })),
        awakenedCoords: [],
      });
    }

    setGameState(res.state);
    setErrorBanner(null);
    setLastEvents(res.events);
    setTargetingMode({ kind: 'NONE' });
    setAbilityPreviewSquares([]);
    setPendingPromotion(null);
    setPendingSeizure(null);
    setSelectedPieceId(null);
    if (res.state.gameOver) {
      setVictoryModalDismissed(false);
    }
  };

  const handleDebugAction = (action: DebugAction) => {
    if (isReplay) setReplayIndex(null);
    const res = dispatchDebugAction(gameState, action, config);
    if (!res.ok) {
      setErrorBanner(res.error ?? 'Debug action failed.');
      return;
    }
    setGameState(res.state);
    setErrorBanner(null);
    setLastEvents(res.events);
    setTargetingMode({ kind: 'NONE' });
    if (res.state.gameOver) {
      setVictoryModalDismissed(false);
    }
  };

  const handleSquareClick = (coord: Coord) => {
    setErrorBanner(null);

    // 1. Debug targeting modes
    if (targetingMode.kind === 'DEBUG_SPAWN') {
      handleDebugAction({
        type: 'DEBUG_SPAWN_PIECE',
        owner: targetingMode.owner,
        pieceType: targetingMode.pieceType,
        pos: coord,
        coins: targetingMode.coins,
      });
      return;
    }
    if (targetingMode.kind === 'DEBUG_TELEPORT') {
      handleDebugAction({
        type: 'DEBUG_TELEPORT_PIECE',
        pieceId: targetingMode.pieceId,
        to: coord,
      });
      return;
    }

    if (isReplay) {
      const clickedPiece = activeSnapshot.pieces.find((p) => sameCoord(p.pos, coord));
      setSelectedPieceId(clickedPiece ? clickedPiece.id : null);
      return;
    }

    // 2. Ability targeting modes
    if (targetingMode.kind === 'SNIPER_SHOOT') {
      if (targetingMode.targetCoords.some((c) => sameCoord(c, coord))) {
        handleExecuteAction({
          type: 'SNIPER_SHOOT',
          pieceId: targetingMode.pieceId,
          target: coord,
        });
      } else {
        setTargetingMode({ kind: 'NONE' });
      }
      return;
    }

    if (targetingMode.kind === 'WIZARD_REVIVE') {
      if (
        targetingMode.targetCoords.some((c) => sameCoord(c, coord)) &&
        activeBanker
      ) {
        handleExecuteAction({
          type: 'WIZARD_REVIVE',
          pieceId: targetingMode.pieceId,
          deadPieceId: targetingMode.deadPieceId,
          target: coord,
          bankerId: activeBanker.id,
        });
      } else {
        setTargetingMode({ kind: 'NONE' });
      }
      return;
    }

    if (targetingMode.kind === 'BEHEMOTH_SWEEP') {
      const behemoth = activeSnapshot.pieces.find((p) => p.id === targetingMode.pieceId);
      const direction = behemoth
        ? getBehemothSweepDirectionFromTarget(behemoth.pos, coord)
        : null;
      if (
        direction &&
        activeBanker &&
        targetingMode.targetCoords.some((c) => sameCoord(c, coord))
      ) {
        handleExecuteAction({
          type: 'BEHEMOTH_SWEEP',
          pieceId: targetingMode.pieceId,
          direction,
          bankerId: activeBanker.id,
        });
      } else {
        setTargetingMode({ kind: 'NONE' });
      }
      return;
    }

    if (targetingMode.kind === 'GAMBLER_WAGER_DASH') {
      if (
        targetingMode.targetCoords.some((c) => sameCoord(c, coord)) &&
        activeBanker
      ) {
        handleExecuteAction({
          type: 'GAMBLER_WAGER_DASH',
          pieceId: targetingMode.pieceId,
          to: coord,
          bankerId: activeBanker.id,
        });
      } else {
        setTargetingMode({ kind: 'NONE' });
      }
      return;
    }

    if (targetingMode.kind === 'GAMBLER_ALL_IN') {
      if (
        targetingMode.targetCoords.some((c) => sameCoord(c, coord)) &&
        activeBanker
      ) {
        handleExecuteAction({
          type: 'GAMBLER_ALL_IN',
          pieceId: targetingMode.pieceId,
          target: coord,
          bankerId: activeBanker.id,
        });
      } else {
        setTargetingMode({ kind: 'NONE' });
      }
      return;
    }

    if (targetingMode.kind === 'SABOTEUR_PLANT_MINE') {
      if (
        targetingMode.targetCoords.some((c) => sameCoord(c, coord)) &&
        activeBanker
      ) {
        handleExecuteAction({
          type: 'SABOTEUR_PLANT_MINE',
          pieceId: targetingMode.pieceId,
          target: coord,
          bankerId: activeBanker.id,
        });
      } else {
        setTargetingMode({ kind: 'NONE' });
      }
      return;
    }

    // 3. Normal movement / capture when own piece is selected
    if (
      selectedPiece &&
      selectedPiece.owner === gameState.currentPlayer &&
      !gameState.gameOver &&
      !gameState.winner
    ) {
      const move = legalMoves.find((m) => sameCoord(m.coord, coord));
      if (move) {
        const promoRow = selectedPiece.owner === 'P1' ? 23 : 0;
        if (selectedPiece.type === 'PAWN' && coord.row === promoRow) {
          setPendingPromotion({ pieceId: selectedPiece.id, to: coord });
          setMobileTab('PLAYER');
          return;
        }
        if (selectedPiece.type === 'LAWYER') {
          const targetEnemy = activeSnapshot.pieces.find(
            (p) =>
              sameCoord(p.pos, coord) &&
              p.owner !== selectedPiece.owner &&
              p.type === 'BANKER' &&
              (p.coins ?? 0) > 0
          );
          if (targetEnemy && currentBankers.length >= 2) {
            setPendingSeizure({
              pieceId: selectedPiece.id,
              to: coord,
              seizedCoins: targetEnemy.coins ?? 0,
            });
            setMobileTab('PLAYER');
            return;
          }
        }
        handleExecuteAction({
          type: 'MOVE',
          pieceId: selectedPiece.id,
          to: coord,
        });
        return;
      }
    }

    // 4. Select piece at clicked square
    const clickedPiece = activeSnapshot.pieces.find((p) => sameCoord(p.pos, coord));
    setSelectedPieceId(clickedPiece ? clickedPiece.id : null);
    setPendingPromotion(null);
    setPendingSeizure(null);
  };

  const handleConfirmPromotion = (promotion: PromotionPieceType) => {
    if (!pendingPromotion) return;
    handleExecuteAction({
      type: 'MOVE',
      pieceId: pendingPromotion.pieceId,
      to: pendingPromotion.to,
      promotion,
    });
  };

  const handleConfirmSeizure = (seizeTargetBankerId: string) => {
    if (!pendingSeizure) return;
    handleExecuteAction({
      type: 'MOVE',
      pieceId: pendingSeizure.pieceId,
      to: pendingSeizure.to,
      seizeTargetBankerId,
    });
  };

  const handleUndo = () => {
    setReplayIndex(null);
    setVictoryModalDismissed(false);
    setTargetingMode({ kind: 'NONE' });
    setPendingPromotion(null);
    setPendingSeizure(null);
    setSelectedPieceId(null);
    setErrorBanner(null);
    setGameState((prev) => undoMove(prev));
  };

  const handleRedo = () => {
    setReplayIndex(null);
    setVictoryModalDismissed(false);
    setTargetingMode({ kind: 'NONE' });
    setPendingPromotion(null);
    setPendingSeizure(null);
    setSelectedPieceId(null);
    setErrorBanner(null);
    setGameState((prev) => redoMove(prev));
  };

  const handleReset = () => {
    setReplayIndex(null);
    setVictoryModalDismissed(false);
    setMoveLogFilter('ALL');
    setTargetingMode({ kind: 'NONE' });
    setPendingPromotion(null);
    setPendingSeizure(null);
    setSelectedPieceId(null);
    setErrorBanner(null);
    setLastEvents(['Match reset to initial 96-piece 24×24 setup (48 per player).']);
    setGameState(createInitialGameState());
  };

  const handleImportJson = (jsonText: string) => {
    const res = importMatchJson(jsonText, config);
    if (!res.ok) {
      setErrorBanner(res.error);
      return;
    }
    setReplayIndex(null);
    setVictoryModalDismissed(false);
    setMoveLogFilter('ALL');
    setTargetingMode({ kind: 'NONE' });
    setPendingPromotion(null);
    setPendingSeizure(null);
    setSelectedPieceId(null);
    setErrorBanner(null);
    setLastEvents(['Imported match scenario JSON successfully.']);
    setGameState(res.state);
  };

  const handleAnalyzePlayer = (player: PlayerId, keyMoveIndex: number | null) => {
    setVictoryModalDismissed(true);
    setRightOpen(true);
    setRightTab('ANALYZER');
    setMobileTab('ANALYZER');
    setMoveLogFilter(player);
    if (keyMoveIndex !== null) {
      setReplayIndex(keyMoveIndex);
    }
  };

  const handleStartReview = () => {
    setVictoryModalDismissed(true);
    setRightOpen(true);
    setRightTab('ANALYZER');
    setMobileTab('ANALYZER');
    setMoveLogFilter('ALL');
    setReplayIndex(gameState.history.length > 0 ? 0 : -1);
  };

  const inDanger = isKingInCheck(
    activeSnapshot.pieces,
    activeSnapshot.currentPlayer,
    config
  );

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-group">
          <div className="brand-title">
            <span>CHECKMAD</span>
            <span className="badge">24×24</span>
          </div>

          {!activeSnapshot.gameOver ? (
            <span
              className={`badge ${
                activeSnapshot.currentPlayer === 'P1' ? 'badge-p1' : 'badge-p2'
              }`}
            >
              {activeSnapshot.currentPlayer === 'P1' ? 'PLAYER 1 TURN' : 'PLAYER 2 TURN'}
            </span>
          ) : (
            <span className="badge badge-gold">MATCH ENDED</span>
          )}

          <span className="badge mono">Turn {activeSnapshot.turnNumber}</span>

          {inDanger && !activeSnapshot.gameOver && (
            <span className="badge badge-danger">
              ⚠ {activeSnapshot.currentPlayer} IN CHECK
            </span>
          )}

          {activeSnapshot.gameOver && (
            <span className="badge badge-gold">
              🏆{' '}
              {activeSnapshot.winner === 'DRAW'
                ? `DRAW BY ${activeSnapshot.winReason}`
                : `${activeSnapshot.winner} WINS BY ${activeSnapshot.winReason}`}
            </span>
          )}
        </div>

        <div className="topbar-group">
          {lastEvents.length > 0 && (
            <span
              style={{
                fontSize: 11,
                color: 'var(--text-secondary)',
                maxWidth: 360,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={lastEvents.join(' | ')}
            >
              {lastEvents[lastEvents.length - 1]}
            </span>
          )}

          <button
            type="button"
            className="btn btn-sm"
            disabled={gameState.history.length === 0}
            onClick={handleUndo}
          >
            ↶ Undo
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={gameState.future.length === 0}
            onClick={handleRedo}
          >
            ↷ Redo
          </button>
          <button type="button" className="btn btn-sm btn-danger" onClick={handleReset}>
            Reset
          </button>
          <button
            type="button"
            className="btn btn-sm btn-primary desktop-only-btn"
            onClick={() => setRightOpen((o) => !o)}
          >
            {rightOpen ? 'Hide Tools' : 'Show Debug & Replay'}
          </button>
        </div>
      </header>

      <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
        {isReplay && (
          <div className="replay-banner">
            <span>
              ⏱ TIME-TRAVEL REPLAY MODE — Viewing{' '}
              {replayIndex! < 0 ? 'Initial Setup' : `Move #${replayIndex! + 1}`} (Read-Only,
              Active Match Untouched)
            </span>
            <button
              type="button"
              className="btn btn-sm btn-gold"
              onClick={() => setReplayIndex(null)}
            >
              Return to Live Match
            </button>
          </div>
        )}

        {errorBanner && (
          <div className="error-banner" style={{ margin: '6px 12px 0' }}>
            {errorBanner}
          </div>
        )}

        <main
          className={`main-grid ${rightOpen ? '' : 'right-collapsed'}`}
          data-mobile-tab={mobileTab}
        >
          <PlayerPanel
            snapshot={activeSnapshot}
            selectedPiece={selectedPiece}
            selectedBankerId={activeBanker?.id ?? null}
            onSelectBanker={setSelectedBankerId}
            targetingMode={targetingMode}
            onSetTargetingMode={setTargetingMode}
            onExecuteAction={handleExecuteAction}
            pendingPromotion={pendingPromotion}
            onConfirmPromotion={handleConfirmPromotion}
            onCancelPromotion={() => setPendingPromotion(null)}
            pendingSeizure={pendingSeizure}
            onConfirmSeizure={handleConfirmSeizure}
            onCancelSeizure={() => setPendingSeizure(null)}
            onPreviewSquares={setAbilityPreviewSquares}
            isReplay={isReplay}
            config={config}
          />

          <Board24x24
            snapshot={activeSnapshot}
            selectedPieceId={selectedPieceId}
            legalMoves={legalMoves}
            abilityPreviewSquares={abilityPreviewSquares}
            abilityDangerSquares={abilityDangerSquares}
            targetingMode={targetingMode}
            overlays={overlays}
            combatVfx={combatVfx}
            isReplay={isReplay}
            showResultButton={Boolean(activeSnapshot.gameOver && (victoryModalDismissed || isReplay))}
            onShowResult={() => {
              setReplayIndex(null);
              setVictoryModalDismissed(false);
            }}
            config={config}
            onSquareClick={handleSquareClick}
          >
            {activeSnapshot.gameOver && !isReplay && !victoryModalDismissed && (
              <VictoryModal
                snapshot={activeSnapshot}
                history={gameState.history}
                onAnalyzePlayer={handleAnalyzePlayer}
                onStartReview={handleStartReview}
                onViewBoard={() => setVictoryModalDismissed(true)}
                onNewMatch={handleReset}
              />
            )}
          </Board24x24>

          {/* Mobile Bottom Panel Tabs */}
          <div className="mobile-panel-tabs" role="tablist" aria-label="Mobile Panel Tabs">
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === 'PLAYER'}
              className={`tab-btn ${mobileTab === 'PLAYER' ? 'active' : ''}`}
              onClick={() => setMobileTab('PLAYER')}
            >
              Play / Unit
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === 'DEBUG'}
              className={`tab-btn ${mobileTab === 'DEBUG' ? 'active' : ''}`}
              onClick={() => {
                setMobileTab('DEBUG');
                setRightTab('DEBUG');
              }}
            >
              Debug
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === 'ANALYZER'}
              className={`tab-btn ${mobileTab === 'ANALYZER' ? 'active' : ''}`}
              onClick={() => {
                setMobileTab('ANALYZER');
                setRightTab('ANALYZER');
              }}
            >
              Analyzer ({gameState.history.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === 'LEDGER'}
              className={`tab-btn ${mobileTab === 'LEDGER' ? 'active' : ''}`}
              onClick={() => {
                setMobileTab('LEDGER');
                setRightTab('LEDGER');
              }}
            >
              Ledger
            </button>
          </div>

          <aside
            className={`right-sidebar ${rightOpen ? '' : 'desktop-hidden'}`}
            aria-label="Debug, Analyzer, and Economy Panels"
          >
            <div className="sidebar-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'DEBUG'}
                className={`tab-btn ${rightTab === 'DEBUG' ? 'active' : ''}`}
                onClick={() => setRightTab('DEBUG')}
              >
                Debug
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'ANALYZER'}
                className={`tab-btn ${rightTab === 'ANALYZER' ? 'active' : ''}`}
                onClick={() => setRightTab('ANALYZER')}
              >
                Analyzer ({gameState.history.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'LEDGER'}
                className={`tab-btn ${rightTab === 'LEDGER' ? 'active' : ''}`}
                onClick={() => setRightTab('LEDGER')}
              >
                Ledger ({activeSnapshot.transactions.length})
              </button>
            </div>

            {rightTab === 'DEBUG' && (
              <DebugPanel
                state={gameState}
                selectedPiece={selectedPiece}
                overlays={overlays}
                onToggleOverlay={(key) =>
                  setOverlays((prev) => ({ ...prev, [key]: !prev[key] }))
                }
                targetingMode={targetingMode}
                onSetTargetingMode={setTargetingMode}
                onDebugAction={handleDebugAction}
                onResetMatch={handleReset}
                onUndo={handleUndo}
                onRedo={handleRedo}
                onExportJson={() => exportMatchJson(gameState)}
                onImportJson={handleImportJson}
              />
            )}

            {rightTab === 'ANALYZER' && (
              <MoveLogPanel
                state={gameState}
                replayIndex={replayIndex}
                onSelectReplayIndex={setReplayIndex}
                playerFilter={moveLogFilter}
                onChangePlayerFilter={setMoveLogFilter}
              />
            )}

            {rightTab === 'LEDGER' && (
              <div className="sidebar-scroll">
                <div className="card">
                  <div className="card-title">
                    <span>Banker Economy Ledger</span>
                    <span className="mono">{activeSnapshot.transactions.length} tx</span>
                  </div>
                  {activeSnapshot.transactions.length === 0 ? (
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      No coin transactions recorded yet.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {[...activeSnapshot.transactions].reverse().map((tx) => (
                        <div
                          key={tx.id}
                          style={{
                            padding: 6,
                            borderRadius: 6,
                            background: 'var(--bg-input)',
                            border: '1px solid var(--border-subtle)',
                            fontSize: 11,
                          }}
                        >
                          <div
                            className="row-flex"
                            style={{ justifyContent: 'space-between' }}
                          >
                            <strong className="mono">
                              T{tx.turn} {tx.player} · {tx.type}
                            </strong>
                            <strong
                              style={{
                                color:
                                  tx.amount >= 0 ? 'var(--accent-emerald)' : '#fca5a5',
                              }}
                            >
                              {tx.amount >= 0 ? `+${tx.amount}` : tx.amount}
                            </strong>
                          </div>
                          <div style={{ color: 'var(--text-secondary)' }}>{tx.reason}</div>
                          <div className="mono" style={{ color: 'var(--text-muted)', fontSize: 10 }}>
                            Banker: {tx.bankerId ?? 'N/A'} · Bal: {tx.resultingBalance}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </aside>
        </main>
      </div>
    </div>
  );
};
