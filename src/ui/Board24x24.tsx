import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BOARD_SIZE } from '../config/boardPreset';
import { BalanceConfig, DEFAULT_BALANCE_CONFIG } from '../config/balanceConfig';
import { COLUMN_LABELS, coordKey, coordToAlgebraic } from '../engine/coords';
import {
  getAegisProtectedSquares,
  getSniperLoSRays,
  getThreatenedPieces,
  MoveTarget,
} from '../engine/rules';
import { Coord, GameSnapshot, Piece, PlayerId } from '../engine/types';
import { PieceIcon } from './PieceIcon';

export interface BoardOverlays {
  legalMoves: boolean;
  attackRange: boolean;
  sniperLoS: boolean;
  xrayMines: boolean;
  aegisProtection: boolean;
  threatenedPieces: boolean;
  combatVfx: boolean;
}

export interface CombatVfxState {
  id: number;
  kind: 'NUKE' | 'BEHEMOTH_SWEEP';
  origin: Coord;
  affectedCoords: Coord[];
  burnedCoords: Array<{ coord: Coord; label: string }>;
  blockedCoords: Coord[];
  savedCoords: Array<{ coord: Coord; label: string }>;
  awakenedCoords: Coord[];
}

export type TargetingMode =
  | { kind: 'NONE' }
  | { kind: 'SNIPER_SHOOT'; pieceId: string; targetCoords: Coord[] }
  | { kind: 'WIZARD_REVIVE'; pieceId: string; deadPieceId: string; targetCoords: Coord[] }
  | { kind: 'BEHEMOTH_SWEEP'; pieceId: string; targetCoords: Coord[] }
  | { kind: 'GAMBLER_WAGER_DASH'; pieceId: string; targetCoords: Coord[] }
  | { kind: 'GAMBLER_ALL_IN'; pieceId: string; targetCoords: Coord[] }
  | { kind: 'SABOTEUR_PLANT_MINE'; pieceId: string; targetCoords: Coord[] }
  | { kind: 'DEBUG_SPAWN'; owner: PlayerId; pieceType: Piece['type']; coins: number }
  | { kind: 'DEBUG_TELEPORT'; pieceId: string };

interface Board24x24Props {
  snapshot: GameSnapshot;
  selectedPieceId: string | null;
  legalMoves: MoveTarget[];
  abilityPreviewSquares: Coord[];
  abilityDangerSquares: Coord[];
  targetingMode: TargetingMode;
  overlays: BoardOverlays;
  combatVfx: CombatVfxState | null;
  isReplay: boolean;
  showResultButton?: boolean;
  onShowResult?: () => void;
  config?: BalanceConfig;
  onSquareClick: (coord: Coord) => void;
  children?: React.ReactNode;
}

export const Board24x24: React.FC<Board24x24Props> = ({
  snapshot,
  selectedPieceId,
  legalMoves,
  abilityPreviewSquares,
  abilityDangerSquares,
  targetingMode,
  overlays,
  combatVfx,
  isReplay,
  showResultButton,
  onShowResult,
  config = DEFAULT_BALANCE_CONFIG,
  onSquareClick,
  children,
}) => {
  const [cellSize, setCellSize] = useState<number>(() =>
    typeof window !== 'undefined' && window.innerWidth <= 900 ? 16 : 30
  );
  const cellSizeRef = useRef(cellSize);
  cellSizeRef.current = cellSize;

  const [hoveredCoord, setHoveredCoord] = useState<Coord | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const isPanning = useRef(false);
  const panStart = useRef({ x: 0, y: 0, scrollLeft: 0, scrollTop: 0 });
  const pinchState = useRef<{
    active: boolean;
    dist0: number;
    cellSize0: number;
    midX0: number;
    midY0: number;
    scrollLeft0: number;
    scrollTop0: number;
  }>({
    active: false,
    dist0: 0,
    cellSize0: 28,
    midX0: 0,
    midY0: 0,
    scrollLeft0: 0,
    scrollTop0: 0,
  });

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;

    const getTouchPair = (touches: TouchList) => {
      const t1 = touches[0];
      const t2 = touches[1];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      const midX = (t1.clientX + t2.clientX) / 2;
      const midY = (t1.clientY + t2.clientY) / 2;
      return { dist, midX, midY };
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        const { dist, midX, midY } = getTouchPair(e.touches);
        pinchState.current = {
          active: true,
          dist0: Math.max(1, dist),
          cellSize0: cellSizeRef.current,
          midX0: midX,
          midY0: midY,
          scrollLeft0: vp.scrollLeft,
          scrollTop0: vp.scrollTop,
        };
      } else {
        pinchState.current.active = false;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchState.current.active) {
        e.preventDefault();
        const { dist, midX, midY } = getTouchPair(e.touches);
        const scale = dist / pinchState.current.dist0;
        const nextSize = Math.max(
          12,
          Math.min(48, Math.round(pinchState.current.cellSize0 * scale))
        );
        setCellSize(nextSize);
        vp.scrollLeft = pinchState.current.scrollLeft0 - (midX - pinchState.current.midX0);
        vp.scrollTop = pinchState.current.scrollTop0 - (midY - pinchState.current.midY0);
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinchState.current.active = false;
      }
    };

    vp.addEventListener('touchstart', onTouchStart, { passive: true });
    vp.addEventListener('touchmove', onTouchMove, { passive: false });
    vp.addEventListener('touchend', onTouchEnd, { passive: true });
    vp.addEventListener('touchcancel', onTouchEnd, { passive: true });

    return () => {
      vp.removeEventListener('touchstart', onTouchStart);
      vp.removeEventListener('touchmove', onTouchMove);
      vp.removeEventListener('touchend', onTouchEnd);
      vp.removeEventListener('touchcancel', onTouchEnd);
    };
  }, []);

  const handleFitBoard = () => {
    const vp = viewportRef.current;
    if (!vp) {
      setCellSize(28);
      return;
    }
    const fitSize = Math.max(12, Math.min(32, Math.floor((vp.clientWidth - 72) / BOARD_SIZE)));
    setCellSize(fitSize);
  };

  const pieceMap = useMemo(() => {
    const map = new Map<string, Piece>();
    for (const p of snapshot.pieces) {
      map.set(coordKey(p.pos), p);
    }
    return map;
  }, [snapshot.pieces]);

  const legalMoveMap = useMemo(() => {
    const map = new Map<string, MoveTarget>();
    if (overlays.legalMoves || selectedPieceId) {
      for (const m of legalMoves) {
        map.set(coordKey(m.coord), m);
      }
    }
    return map;
  }, [legalMoves, overlays.legalMoves, selectedPieceId]);

  const targetingSet = useMemo(() => {
    const set = new Set<string>();
    if (
      targetingMode.kind === 'SNIPER_SHOOT' ||
      targetingMode.kind === 'WIZARD_REVIVE' ||
      targetingMode.kind === 'BEHEMOTH_SWEEP' ||
      targetingMode.kind === 'GAMBLER_WAGER_DASH' ||
      targetingMode.kind === 'GAMBLER_ALL_IN' ||
      targetingMode.kind === 'SABOTEUR_PLANT_MINE'
    ) {
      for (const c of targetingMode.targetCoords) set.add(coordKey(c));
    }
    for (const c of abilityPreviewSquares) set.add(coordKey(c));
    return set;
  }, [targetingMode, abilityPreviewSquares]);

  const vfxLookup = useMemo(() => {
    const empty = {
      active: false,
      kind: 'NUKE' as 'NUKE' | 'BEHEMOTH_SWEEP',
      affected: new Set<string>(),
      burned: new Map<string, string>(),
      blocked: new Set<string>(),
      saved: new Map<string, string>(),
      awakened: new Set<string>(),
    };
    if (!overlays.combatVfx || !combatVfx) return empty;
    const affected = new Set<string>(combatVfx.affectedCoords.map(coordKey));
    const burned = new Map<string, string>();
    for (const b of combatVfx.burnedCoords) burned.set(coordKey(b.coord), b.label);
    const blocked = new Set<string>(combatVfx.blockedCoords.map(coordKey));
    const saved = new Map<string, string>();
    for (const s of combatVfx.savedCoords) saved.set(coordKey(s.coord), s.label);
    const awakened = new Set<string>(combatVfx.awakenedCoords.map(coordKey));
    return {
      active: true,
      kind: combatVfx.kind,
      affected,
      burned,
      blocked,
      saved,
      awakened,
    };
  }, [overlays.combatVfx, combatVfx]);

  const dangerSet = useMemo(() => {
    const set = new Set<string>();
    for (const c of abilityDangerSquares) set.add(coordKey(c));
    return set;
  }, [abilityDangerSquares]);

  const aegisSet = useMemo(() => {
    const set = new Set<string>();
    if (!overlays.aegisProtection) return set;
    for (const c of getAegisProtectedSquares(snapshot.pieces, config)) {
      set.add(coordKey(c));
    }
    return set;
  }, [overlays.aegisProtection, snapshot.pieces, config]);

  const sniperLoSSet = useMemo(() => {
    const set = new Set<string>();
    if (!overlays.sniperLoS && targetingMode.kind !== 'SNIPER_SHOOT') return set;
    const snipers = snapshot.pieces.filter((p) =>
      targetingMode.kind === 'SNIPER_SHOOT'
        ? p.id === targetingMode.pieceId
        : p.type === 'SNIPER'
    );
    for (const s of snipers) {
      for (const ray of getSniperLoSRays(s, snapshot.pieces, config)) {
        for (const sq of ray.squares) {
          set.add(coordKey(sq));
        }
      }
    }
    return set;
  }, [overlays.sniperLoS, targetingMode, snapshot.pieces, config]);

  const threatenedSet = useMemo(() => {
    if (!overlays.threatenedPieces) return new Set<string>();
    const p1Threats = getThreatenedPieces(snapshot.pieces, 'P2', config);
    const p2Threats = getThreatenedPieces(snapshot.pieces, 'P1', config);
    return new Set([...p1Threats, ...p2Threats]);
  }, [overlays.threatenedPieces, snapshot.pieces, config]);

  const attackRangeSet = useMemo(() => {
    const set = new Set<string>();
    if (!overlays.attackRange || !selectedPieceId) return set;
    const sel = snapshot.pieces.find((p) => p.id === selectedPieceId);
    if (!sel) return set;
    for (const m of legalMoves) {
      set.add(coordKey(m.coord));
    }
    if (sel.type === 'SNIPER') {
      for (const ray of getSniperLoSRays(sel, snapshot.pieces, config)) {
        for (const sq of ray.squares) set.add(coordKey(sq));
      }
    }
    return set;
  }, [overlays.attackRange, selectedPieceId, snapshot.pieces, legalMoves, config]);

  const visibleMinesMap = useMemo(() => {
    const map = new Map<string, { owner: PlayerId; order: number }[]>();
    const p1Mines = snapshot.mines.filter((m) => m.owner === 'P1');
    const p2Mines = snapshot.mines.filter((m) => m.owner === 'P2');

    const pushMine = (owner: PlayerId, list: typeof p1Mines) => {
      list.forEach((m, idx) => {
        if (!overlays.xrayMines && m.owner !== snapshot.currentPlayer) return;
        const k = coordKey(m.pos);
        const arr = map.get(k) ?? [];
        arr.push({ owner, order: idx + 1 });
        map.set(k, arr);
      });
    };
    pushMine('P1', p1Mines);
    pushMine('P2', p2Mines);
    return map;
  }, [snapshot.mines, snapshot.currentPlayer, overlays.xrayMines]);

  const selectedPiece = snapshot.pieces.find((p) => p.id === selectedPieceId) ?? null;

  // Rows rendered top-down: row 23 (24) at top down to row 0 (1) at bottom
  const rowsTopToBottom = useMemo(() => {
    const arr: number[] = [];
    for (let r = BOARD_SIZE - 1; r >= 0; r--) arr.push(r);
    return arr;
  }, []);

  const colsLeftToRight = useMemo(() => {
    const arr: number[] = [];
    for (let c = 0; c < BOARD_SIZE; c++) arr.push(c);
    return arr;
  }, []);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button === 1 || e.shiftKey) {
      e.preventDefault();
      const vp = viewportRef.current;
      if (!vp) return;
      isPanning.current = true;
      panStart.current = {
        x: e.clientX,
        y: e.clientY,
        scrollLeft: vp.scrollLeft,
        scrollTop: vp.scrollTop,
      };
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isPanning.current || !viewportRef.current) return;
    const dx = e.clientX - panStart.current.x;
    const dy = e.clientY - panStart.current.y;
    viewportRef.current.scrollLeft = panStart.current.scrollLeft - dx;
    viewportRef.current.scrollTop = panStart.current.scrollTop - dy;
  };

  const stopPan = () => {
    isPanning.current = false;
  };

  return (
    <div className="board-stage">
      <div className="board-toolbar">
        <div className="row-flex">
          <span style={{ fontWeight: 700, color: 'var(--text-secondary)' }}>
            24×24 Tactical Grid
          </span>
          <span className="badge mono">
            {hoveredCoord ? coordToAlgebraic(hoveredCoord) : '--'}
          </span>
          {targetingMode.kind !== 'NONE' && (
            <span className="badge badge-gold">
              TARGETING: {targetingMode.kind.replaceAll('_', ' ')}
            </span>
          )}
          {showResultButton && onShowResult && (
            <button
              type="button"
              className="btn btn-sm btn-gold"
              onClick={onShowResult}
            >
              🏆 Show Result
            </button>
          )}
        </div>

        <div className="row-flex">
          <span className="pan-hint" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Shift+Drag / 2-Finger Pinch &amp; Pan
          </span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setCellSize((s) => Math.max(12, s - 4))}
            title="Zoom Out"
          >
            −
          </button>
          <span className="mono" style={{ fontSize: 11, minWidth: 38, textAlign: 'center' }}>
            {cellSize}px
          </span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setCellSize((s) => Math.min(48, s + 4))}
            title="Zoom In"
          >
            +
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleFitBoard}
            title="Fit Board"
          >
            Fit
          </button>
        </div>
      </div>

      <div
        ref={viewportRef}
        className="board-viewport"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={stopPan}
        onMouseLeave={stopPan}
      >
        <div
          className="board-wrapper"
          style={{ '--cell-size': `${cellSize}px` } as React.CSSProperties}
        >
          {/* Top-left corner */}
          <div />
          {/* Top A-X labels */}
          <div className="axis-row">
            {colsLeftToRight.map((c) => (
              <span key={`top-${c}`}>{COLUMN_LABELS[c]}</span>
            ))}
          </div>
          <div />

          {/* Left 24..1 labels */}
          <div className="axis-col">
            {rowsTopToBottom.map((r) => (
              <span key={`left-${r}`}>{r + 1}</span>
            ))}
          </div>

          {/* 24x24 Squares */}
          <div className="board-grid" role="grid" aria-label="CheckMad 24 by 24 Board">
            {rowsTopToBottom.map((row) =>
              colsLeftToRight.map((col) => {
                const coord = { col, row };
                const k = coordKey(coord);
                const occupant = pieceMap.get(k);
                const isLight = (col + row) % 2 === 1;
                const isClassicalCenter = col >= 8 && col <= 15;
                const isSelected = selectedPiece && coordKey(selectedPiece.pos) === k;
                const legal = targetingMode.kind === 'NONE' && !isReplay ? legalMoveMap.get(k) : undefined;
                const isAbilityTarget = targetingSet.has(k);
                const isAbilityDanger = dangerSet.has(k);
                const isAegis = aegisSet.has(k);
                const isLoS = sniperLoSSet.has(k);
                const isThreat = occupant ? threatenedSet.has(occupant.id) : false;
                const isRange = attackRangeSet.has(k);
                const minesHere = visibleMinesMap.get(k);
                const isFxAffected = vfxLookup.active && vfxLookup.affected.has(k);
                const isFxBlocked = vfxLookup.active && vfxLookup.blocked.has(k);
                const isFxAwakened = vfxLookup.active && vfxLookup.awakened.has(k);
                const fxBurnLabel = vfxLookup.active ? vfxLookup.burned.get(k) : undefined;
                const fxSavedLabel = vfxLookup.active ? vfxLookup.saved.get(k) : undefined;
                const isCheckedKing =
                  occupant?.type === 'KING' && snapshot.inCheck === occupant.owner;

                const classes = [
                  'square',
                  isLight ? 'light' : 'dark',
                  isClassicalCenter ? 'classical' : '',
                  isSelected ? 'selected' : '',
                  legal && !legal.isCapture && overlays.legalMoves ? 'legal-move' : '',
                  legal && !legal.isCapture && !overlays.legalMoves ? 'legal-move' : '',
                  legal && legal.isCapture ? 'legal-capture' : '',
                  isAbilityTarget ? 'ability-target' : '',
                  isAbilityDanger ? 'ability-danger' : '',
                  isAegis ? 'overlay-aegis' : '',
                  isLoS ? 'overlay-los' : '',
                  isThreat ? 'overlay-threat' : '',
                  isCheckedKing ? 'king-in-check' : '',
                  isRange ? 'overlay-range' : '',
                  isFxAffected
                    ? vfxLookup.kind === 'NUKE'
                      ? 'fx-nuke-blast'
                      : 'fx-behemoth-beam'
                    : '',
                  isFxBlocked || fxSavedLabel ? 'fx-aegis-block' : '',
                  isFxAwakened ? 'fx-behemoth-awaken' : '',
                ]
                  .filter(Boolean)
                  .join(' ');

                return (
                  <button
                    key={k}
                    type="button"
                    className={classes}
                    data-coord={coordToAlgebraic(coord)}
                    onMouseEnter={() => setHoveredCoord(coord)}
                    onClick={() => onSquareClick(coord)}
                    aria-label={`${coordToAlgebraic(coord)}${occupant ? ` ${occupant.owner} ${occupant.type}` : ''}`}
                  >
                    {minesHere &&
                      minesHere.map((m, i) => (
                        <span
                          key={`${k}-m-${i}`}
                          className={`mine-marker ${m.owner === 'P2' ? 'p2' : ''}`}
                          title={`${m.owner} Hidden Mine #${m.order}`}
                        >
                          M{m.order}
                        </span>
                      ))}
                    {occupant && (
                      <PieceIcon piece={occupant} size={Math.max(16, cellSize - 5)} />
                    )}
                    {fxBurnLabel && (
                      <span
                        key={`burn-${combatVfx?.id}-${k}`}
                        className="fx-burn-ghost"
                        title={`Burned: ${fxBurnLabel}`}
                      >
                        🔥
                      </span>
                    )}
                    {isFxBlocked && (
                      <span
                        key={`blk-${combatVfx?.id}-${k}`}
                        className="fx-status-pill shield"
                      >
                        🛡 BLOCK
                      </span>
                    )}
                    {!isFxBlocked && fxSavedLabel && (
                      <span
                        key={`svd-${combatVfx?.id}-${k}`}
                        className="fx-status-pill shield"
                      >
                        🛡 SAVED
                      </span>
                    )}
                    {isFxAwakened && (
                      <span
                        key={`awk-${combatVfx?.id}-${k}`}
                        className="fx-status-pill awaken"
                      >
                        ⚡ AWAKEN
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>

          {/* Right 24..1 labels */}
          <div className="axis-col">
            {rowsTopToBottom.map((r) => (
              <span key={`right-${r}`}>{r + 1}</span>
            ))}
          </div>

          <div />
          {/* Bottom A-X labels */}
          <div className="axis-row">
            {colsLeftToRight.map((c) => (
              <span key={`bot-${c}`}>{COLUMN_LABELS[c]}</span>
            ))}
          </div>
          <div />
        </div>
      </div>

      {children}
    </div>
  );
};
