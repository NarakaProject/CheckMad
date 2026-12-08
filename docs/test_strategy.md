# CheckMad — Test Strategy

## Test Framework
- **Vitest** (`environment: 'node'`) running directly against `src/engine/` and `src/config/` with zero browser mocking required for rule verification.

## Test Suites (`tests/`)

1. **`tests/board.test.ts` — Board, Coordinates & Roster Integrity**
   - 24×24 boundaries and `A1..X24` algebraic conversion.
   - Initial 96-piece setup (`48` P1 + `48` P2, `24` pawns per player across `A–X`, all `18` `PieceType` values present, zero coordinate overlaps).
   - Debug piece removal and snapshot validation.

2. **`tests/movement.test.ts` — Movement & Capture Rules (All 18 Types)**
   - Classical pieces (`KING`, `QUEEN`, `ROOK`, `BISHOP`, `KNIGHT`, `PAWN` 1/2-step & promotion).
   - Specialists (`BANKER` diag + local, `AEGIS`, `TELEPORTER`, `LAWYER` 1–2 sq 8-dir, `WIZARD` 1–2 sq 8-dir, `GAMBLER`, `MIMIC`).
   - `NINJA`: 8-step diagonal jumping without intermediate slashing.
   - `SNIPER`: Four hollow `3×3` zones (`32` valid squares, center squares `(0, ±2)` and `(±2, 0)` excluded) with capture-on-move enabled.
   - `GODZILLA` (`EGGS` non-capturing vs `AWAKENED` 1–2 sq capture), `NUKE` (1-sq orthogonal non-capturing), `SABOTEUR` (1–2 sq orthogonal, Holy Piece exclusion).

3. **`tests/specials.test.ts` — Special Abilities & Interactions**
   - `BANKER` kill reward & wallet isolation.
   - `LAWYER` asset seizure across all 3 Banker counts: `0` Bankers (coins burn), `1` Banker (auto-transfer), `2` Bankers (explicit `seizeTargetBankerId` routing to Banker 1 or Banker 2, rejecting ambiguous action without target).
   - `SNIPER` 9-step 8-dir LoS first-blocker rule (including friendly fire) and separate turn consumption.
   - `WIZARD` Necromancy (`5` kills + `2,500` coins + adjacent empty square + `KING`/`QUEEN` exclusion).
   - `NUKE` 5×5 detonation, `GODZILLA` immunity & `EGGS -> AWAKENED` evolution, `AEGIS` protection.
   - `GODZILLA` Atomic Line Sweep (`5,000` coins, 1 chosen direction `UP`/`DOWN`/`LEFT`/`RIGHT` leaving other directions untouched, two-way `AEGIS` blocking).
   - `GAMBLER` Wager Dash win/miss and All-In Strike (`2,000 + 2,000 = 4,000` win payout vs burn + `EXHAUSTED` expiry).
   - `SABOTEUR` 3-mine limit (4th removes oldest without explosion), friendly fire, King pushback + `SHOCKED` blocking `TELEPORTER`, and `AEGIS` neutralization.
   - `TELEPORTER` 1-square adjacency requirement (rejects distant Teleporter, allows adjacent Teleporter extraction to nearest safe empty square).
   - `MIMIC` base moveset copying (including hollow `3×3` when copying `SNIPER`), Holy Piece exclusion, and `MIMIC` vs `MIMIC` moveset reset.

4. **`tests/economy_state.test.ts` — Economy, Check/Checkmate/Resign, Analyzer, Undo/Redo, JSON I/O & Replay**
   - Atomic rejection of invalid/unaffordable actions without partial mutation or negative Banker balances.
   - King non-elimination invariant (cannot be captured, Sniper-shot, nuked, or swept), `isKingInCheck` detection, forced Check-resolving legal actions (`getLegalActions`), `CHECKMATE`, and `RESIGN` (`gameOver` blocking normal turns).
   - Move Analyzer deterministic evaluation for `CHECKMATE`, `RESIGN`, and zero-kill `NUKE` awakening `GODZILLA` (`INACCURACY` in early game without key losses, `MISTAKE`/`BLUNDER` when sacrificing key allies or exposing Banker/King, `GOOD` when playfield & sweep funds are ready).
   - Turn progression, Debug action tagging (`isDebug: true`), Undo/Redo restoration, JSON Export/Import validation, and non-mutating Time-Travel Replay.
