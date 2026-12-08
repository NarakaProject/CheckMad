# CheckMad — Rule Ambiguities & Authoritative Clarifications

This document tracks resolved clarifications from the CheckMad specification updates as well as remaining configurable edge cases. All values below are synchronized with `Blueprint.md`, `src/config/balanceConfig.ts`, `src/config/boardPreset.ts`, and `src/engine/`.

---

## 1. Initial Roster & Wing Slot Ordering (`48` Pieces per Player / `96` Total)
- **Authoritative Rule:** Each player starts with **48 pieces** (`96` total) across all `24` columns `A–X`, using **18** `PieceType` values (`KING`, `QUEEN`, `ROOK`, `BISHOP`, `KNIGHT`, `PAWN`, `BANKER`, `AEGIS`, `TELEPORTER`, `NINJA`, `SNIPER`, `NUKE`, `BEHEMOTH`, `WIZARD`, `LAWYER`, `GAMBLER`, `SABOTEUR`, `MIMIC`).
- **Layout:**
  - Front rank (`row 2` for P1, `row 23` for P2): **24 Pawns** across `A–X`.
  - Back rank (`row 1` for P1, `row 24` for P2):
    - Left Wing (`A–H`): `NINJA, TELEPORTER, AEGIS, BANKER, SNIPER, NUKE, BEHEMOTH, WIZARD`
    - Classical Center (`I–P`): `ROOK, KNIGHT, BISHOP, QUEEN, KING, BISHOP, KNIGHT, ROOK`
    - Right Wing (`Q–X`): `LAWYER, GAMBLER, SABOTEUR, MIMIC, BANKER, AEGIS, TELEPORTER, NINJA`
- **Controlling Configuration:** `src/config/boardPreset.ts` (`WING_LEFT_ORDER`, `CLASSICAL_BACK_ORDER`, `WING_RIGHT_ORDER`).

---

## 2. Ninja & Sniper Ranges (`ninjaMaxRange: 8`, `sniperMaxRange: 9`)
- **Authoritative Rule:**
  - **Ninja** moves and captures diagonally up to `8` steps (`ninjaMaxRange: 8`, e.g., `A1 -> I9`), jumping friendly/enemy pieces without slashing intermediate units.
  - **Sniper** shoots up to `9` steps (`sniperMaxRange: 9`, e.g., `A1 -> J10` / `J1` / `A10`) in 8 directions (`SNIPER_SHOOT`), hitting the first blocking piece regardless of ownership on a separate turn from moving.
- **Controlling Configuration:** `src/config/balanceConfig.ts` (`ninjaMaxRange`, `sniperMaxRange`).

---

## 3. Sniper Hollow 3×3 Movement Zones & Capture-on-Move
- **Authoritative Rule:** Sniper's movement uses four `3×3` rectangular zones in the `up`, `down`, `left`, and `right` directions from Sniper, **with the center square of each `3×3` zone removed** (`(0, ±2)` and `(±2, 0)`, leaving 8 valid squares per zone = 32 squares total). Sniper **may both move and capture** an enemy piece occupying any valid square in those 4 hollow `3×3` zones in 1 turn (without jumping/slashing intermediate squares).
- **Controlling Configuration & Function:** `src/config/balanceConfig.ts` (`sniperMoveCanCapture: true`), `src/engine/rules.ts` (`getSniperZoneSquares`).

---

## 4. Gambler All-In Strike Formula (`2,000 + 2,000 = 4,000`) & Failure Mode
- **Authoritative Rule:** All-In Strike stakes `2,000` coins from a living Banker. On success against an unobstructed enemy within radius 2, the target is eliminated and the Banker receives **`2,000` stake return + `2,000` profit = `4,000` coins total** (`computeGamblerAllInPayout`). On failure (empty square, blocked step-1 ray, or non-collinear knight offset), the `2,000` stake is burned and Gambler becomes `EXHAUSTED` for the owner's next turn.
- **Controlling Configuration & Function:** `src/config/balanceConfig.ts` (`gamblerAllInCost`, `gamblerAllInProfit`, `gamblerAllInPayout`), `src/engine/economy.ts` (`computeGamblerAllInPayout`), `src/engine/engine.ts` (`dispatchAction` case `'GAMBLER_ALL_IN'`).

---

## 5. Lawyer Asset Seizure Banker Target Selection (`0` vs `1` vs `2` Bankers)
- **Authoritative Rule:** When `LAWYER` captures an enemy `BANKER`:
  - **0 living allied Bankers:** Seized coins are burned (`BANKER_DEATH_BURN`).
  - **1 living allied Banker:** Seized coins are **automatically transferred** to that sole living Banker without extra prompt.
  - **2 (or more) living allied Bankers:** The player **explicitly selects** Banker 1 or Banker 2 (`action.seizeTargetBankerId`), recorded deterministically in `EconomyTransaction`, `MoveLogEntry.events`, and `snapshotAfter` for Undo/Redo and Time-Travel Replay.
- **Controlling Functions:** `src/engine/engine.ts` (`eliminatePiece`, `dispatchAction` case `'MOVE'`), `src/ui/PlayerPanel.tsx` / `src/App.tsx` (`pendingSeizure`).

---

## 6. Banker Local Movement Radius
- **Remaining Ambiguity:** `Blueprint.md` illustrates Banker's local reach as `A1..C5` from `B2` alongside unlimited diagonal movement.
- **Why It Matters:** Controls whether Banker's non-diagonal reach is a 3×3 (`radius 1`) or larger local zone.
- **Provisional Decision:** Configured as Chebyshev radius `bankerLocalRadius: 1` (3×3 neighborhood around Banker, adding the 4 adjacent orthogonal squares to its unlimited diagonals).
- **Controlling Configuration & Function:** `src/config/balanceConfig.ts` (`bankerLocalRadius`), `src/engine/rules.ts` (`getBankerMoves`).

---

## 7. Aegis Protection Radius & Two-Way Blocking Geometry
- **Remaining Ambiguity:** Exact protection radius around an active Aegis unit (whose owner's King is alive).
- **Provisional Decision:**
  - Active Aegis protects itself and all squares within Chebyshev distance `<= aegisProtectionRadius` (default `1`, 3×3 aura).
  - Behemoth's **Atomic Line Sweep** sweeps outward in **1 player-chosen cardinal direction** (`UP`, `DOWN`, `LEFT`, or `RIGHT` from Behemoth) and stops immediately upon encountering any active Aegis (allied or enemy), leaving that Aegis and everything beyond it unharmed; pieces inside an active Aegis aura also survive.
  - Stepping on a Saboteur mine inside an active Aegis aura neutralizes the mine harmlessly without killing or pushing/shocking the unit.
- **Controlling Configuration & Function:** `src/config/balanceConfig.ts` (`aegisProtectionRadius: 1`), `src/engine/rules.ts` (`isSquareProtectedByAegis`, `getBehemothSweepAffectedSquares`).

---

## 8. Teleporter Emergency Extraction Adjacency & Tie-Breaking
- **Authoritative Rule & Remaining Ambiguity:**
  - **1-Square Adjacency Requirement:** A `TELEPORTER` may only activate `Emergency Extraction` when it is directly adjacent to the allied `KING` (`chebyshevDist(teleporter.pos, king.pos) <= 1`). Distant Teleporters cannot extract the King across the board and do not count as legal Check escapes.
  - **Tie-Breaking:** When multiple empty squares around an eligible adjacent Teleporter have equal shortest distance, empty squares are sorted by ascending Euclidean distance squared `dc² + dr²`, then Chebyshev distance, then safer home-side rank (`row` ascending for `P1`, descending for `P2`), then `col` ascending.
- **Controlling Functions:** `src/engine/rules.ts` (`canUseTeleporterExtraction`, `findTeleporterLandingSquare`).

---

## 9. King Safety (Check, Checkmate, Stalemate, Resign), Castling, En Passant, and Wizard Revival State
- **Authoritative Rules & Remaining Ambiguities:**
  - **No King Elimination:** Kings cannot be captured, shot, nuked, swept, or killed by mines. Direct threat to a King places that player in Check (`inCheck`).
  - **Strict Check Resolution:** When `inCheck`, `getLegalActions` filters all movement and special abilities so only actions leaving `isKingInCheck(after, player) === false` are allowed.
  - **End Conditions:** Zero legal actions while `inCheck` triggers `CHECKMATE` (`gameOver = true`, `winReason = 'CHECKMATE'`); zero legal actions while not in Check triggers `STALEMATE` (`DRAW`); active players may also `RESIGN` (`winReason = 'RESIGN'`).
  - **Castling & En Passant:** Omitted in the initial prototype.
  - **Wizard Revival & Mine Credits:** Wizard revival restores non-Holy allied pieces with `kills: 0`, `coins: 0`, `statusEffects: []`, `behemothPhase: 'EGGS'`, and `mimicMoveset: 'MIMIC'`. Enemy mine kills credit `+1` kill to the mine owner's living `SABOTEUR`.
- **Controlling Functions:** `src/engine/rules.ts` (`isKingInCheck`, `getLegalActions`, `hasAnyLegalAction`), `src/engine/engine.ts` (`evaluateEndOrCheckState`, `dispatchAction`).
