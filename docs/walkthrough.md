# CheckMad — Prototype Walkthrough & Verification Summary

## 1. Implemented Mechanics & Specification Alignments

1. **48-Piece per Player / 96-Total 24×24 Roster (18 `PieceType`s)**
   - Columns `A–X` on front rank (`row 2` for P1, `row 23` for P2) hold **24 Pawns** per player.
   - Columns `A–X` on back rank (`row 1` for P1, `row 24` for P2) hold **24 pieces** per player:
     - Left Wing (`A–H`): `NINJA, TELEPORTER, AEGIS, BANKER, SNIPER, NUKE, BEHEMOTH (EGGS), WIZARD`
     - Classical Center (`I–P`): `ROOK, KNIGHT, BISHOP, QUEEN, KING, BISHOP, KNIGHT, ROOK`
     - Right Wing (`Q–X`): `LAWYER, GAMBLER, SABOTEUR, MIMIC, BANKER, AEGIS, TELEPORTER, NINJA`
   - Configured in `src/config/boardPreset.ts` and reflected consistently in `Blueprint.md`, `docs/architecture.md`, `docs/rule_ambiguities.md`, and `tests/board.test.ts`.

2. **Ninja & Sniper Rules**
   - **Ninja (`ninjaMaxRange: 8`)**: Diagonal movement up to 8 steps, jumping over friendly and enemy pieces without intermediate slashing, capturing only at the final destination square.
   - **Sniper Hollow `3×3` Zones + Capture-on-Move**: Moves and captures in 1 turn within four `3×3` rectangular zones (`up`, `down`, `left`, `right`) with each zone's center square (`(0, ±2)` and `(±2, 0)`) excluded (`32` valid squares total).
   - **Sniper `9`-Step 8-Direction LoS Shot**: Separate turn action (`SNIPER_SHOOT`), striking the first blocking piece (friendly or enemy) along 8 orthogonal/diagonal rays up to `9` steps (`sniperMaxRange: 9`).

3. **Gambler All-In Strike (`2,000 + 2,000 = 4,000`)**
   - Stakes `2,000` coins from a living Banker (`gamblerAllInCost: 2000`).
   - On unobstructed success within radius 2, eliminates target and pays `computeGamblerAllInPayout(2000, 2000) = 4000` coins (`2,000` stake return + `2,000` profit).
   - On failure or obstruction, burns the `2,000` stake and applies `EXHAUSTED` for the owner's next turn.

4. **Lawyer (`Pengacara`) Asset Seizure Target Routing (`0` / `1` / `2` Bankers)**
   - **0 living allied Bankers:** Seized enemy Banker coins are burned (`BANKER_DEATH_BURN`).
   - **1 living allied Banker:** Seized coins automatically transfer to that sole living Banker without extra UI prompt.
   - **2+ living allied Bankers:** Engine requires deterministic `seizeTargetBankerId` on `MOVE`, and UI opens a **Lawyer Seizure Target** picker in `PlayerPanel` so the player directs the coins to Banker 1 or Banker 2. Choice and resulting balances are preserved in `transactions`, `MoveLogEntry`, Undo/Redo, and Time-Travel Replay.

5. **Wizard, Nuclear Bomb, Behemoth, Aegis, Saboteur, Teleporter & Mimic**
   - All remaining special mechanics (`Wizard` 5-kill + 2,500-coin Necromancy excluding Holy Pieces; `Nuclear Bomb` 5×5 blast sparing `Behemoth` and `Aegis` with fiery 5×5 + burn/awaken/shield Combat VFX; `Behemoth` `EGGS -> AWAKENED` evolution and 5,000-coin 1-direction `Atomic Line Sweep` (`UP`/`DOWN`/`LEFT`/`RIGHT`) with two-way `Aegis` blocking and beam/nullify VFX; `Saboteur` max-3 hidden mines with friendly fire and King pushback/`SHOCKED`; `Teleporter` 1-square adjacent deterministic nearest-square extraction blocked by `SHOCKED` or distance > 1; `Mimic` base-moveset inheritance excluding Holy Pieces and resetting vs enemy `Mimic`) are implemented in `src/engine/rules.ts`, `src/engine/engine.ts`, and `src/ui/Board24x24.tsx`.

6. **Check, Checkmate, Stalemate, Resign & Context-Aware Move Analyzer**
   - Kings are strictly protected from elimination across all moves, captures, Sniper shots, Nuclear blasts, Behemoth sweeps, and mines.
   - `isKingInCheck`, `getLegalActions`, and `hasAnyLegalAction` in `src/engine/rules.ts` filter actions during Check so only King-saving moves/abilities are permitted, and detect `CHECKMATE` / `STALEMATE` cleanly.
   - Players can resign at any point during their turn (`RESIGN` action and UI control), ending the match with `gameOver = true`.
   - `src/engine/analyzer.ts` classifies `CHECKMATE`, `RESIGN`, and zero-kill `NUKE` detonations that awaken `BEHEMOTH` (`EGGS -> AWAKENED`) using playfield readiness, Banker reserve, key-ally loss, and King safety (`INACCURACY` vs `MISTAKE`/`BLUNDER` vs `GOOD`) without false automatic `BLUNDER`s.

## 2. Verification Results

- **Unit & Mechanical Tests (`npm test`)**:
  - `tests/board.test.ts`: 4 passed
  - `tests/movement.test.ts`: 7 passed
  - `tests/specials.test.ts`: 10 passed
  - `tests/economy_state.test.ts`: 9 passed
  - **Total:** 4 test files, **30 passed / 30 total** (0 failed, 0 skipped).
- **Type Check & Production Build (`npm run build`)**:
  - `tsc -b && vite build` exited with code `0`.

## 3. Running & Playing Locally

- **Test Command:** `npm test`
- **Build Command:** `npm run build`
- **Dev Server Command:** `npm run dev -- --port 5173 --strictPort`
- **Local URL:** `http://localhost:5173/`
