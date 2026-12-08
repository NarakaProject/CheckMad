# CheckMad

**Chess on steroids.** CheckMad is a two-player tactical board game played on a **24×24** grid (`576` squares) with **96 starting pieces** (`48` per side), a decentralized coin economy tied to living units on the board, hidden mines, line-of-sight sniping, nuclear detonations, and an evolving kaiju.

Built in TypeScript and React with a pure, UI-independent game engine and a built-in sandbox/replay workstation for playtesting and balance tuning.

---

## What Makes It Different From Chess

- **24×24 Board (`A1`–`X24`):** An 8×8 classical chess core (`I–P`) flanked by two 8-column specialist wings (`A–H` and `Q–X`) behind a full 24-pawn frontline.
- **No Global Wallet:** Coins live inside individual **Banker** pieces. Kill an enemy with a Banker to earn coins, keep your Bankers alive to pay for high-stakes abilities, or lose everything if an enemy **Lawyer** catches your Banker and seizes the cash.
- **Kings Cannot Be Deleted:** You win by **Checkmate** or **Resign** (with **Stalemate** as a draw). Sniper shots, 5×5 nukes, Behemoth beams, and hidden mines cannot erase a King from the board — instead, putting a King under threat forces legal Check-resolving moves, and zero escapes ends the game cleanly.

---

## Starting Roster (48 Pieces Per Player)

- **Front Rank (`A–X`, rows `2` / `23`):** `24` Pawns (`8` classical center + `16` wing pawns).
- **Back Rank (`A–X`, rows `1` / `24`):**
  - **Left Wing (`A–H`):** Ninja, Teleporter, Aegis, Banker, Sniper, Nuclear Bomb, Behemoth (`EGGS`), Wizard
  - **Classical Core (`I–P`):** Rook, Knight, Bishop, Queen, King, Bishop, Knight, Rook
  - **Right Wing (`Q–X`):** Lawyer, Gambler, Saboteur, Mimic, Banker, Aegis, Teleporter, Ninja

---

## The 18 Piece Types & Mechanics

### Classical Core (6)
- **King (`K`) & Queen (`Q`) — *The Holy Pieces*:** Standard chess rules. Immune to Wizard Necromancy, Mimic copying, and regular Saboteur captures.
- **Rook (`R`), Bishop (`B`), Knight (`N`), Pawn (`P`):** Standard chess movement and captures (with 2-square pawn opening step from starting rank and promotion to `Q`/`R`/`B`/`N` on the final rank).

### Economy, Defense & Utility (5)
- **Banker (`BK`):** Moves/captures diagonally without range limit plus a 1-square local radius. Earns `+500` coins per kill and stores its own independent wallet.
- **Lawyer (`LW`):** Moves/captures 1–2 squares in 8 directions (no jumping). Capturing an enemy Banker seizes all of its coins (auto-directed if you have 1 living Banker, or you choose Banker 1 vs Banker 2 if both are alive; burned if you have none).
- **Aegis (`AE`):** Moves 1 square in 8 directions. While your King is alive, projects a `3×3` **Absolute Barrier** protecting units inside from Nuclear blasts and Saboteur mines, and acts as a **two-way shield** that stops Behemoth's beam (for both allies and enemies).
- **Teleporter (`TP`):** Moves 1 square in 8 directions. **Emergency Extraction** pulls your King to the nearest safe empty square around the Teleporter — **only** if the Teleporter is directly adjacent (`1` square) to the King and the King is not `SHOCKED`.
- **Wizard (`WZ`):** Moves 1–2 squares in 8 directions. After scoring **5 kills** and paying **2,500 coins**, revives one dead allied non-Holy piece onto an empty adjacent square.

### Specialists & Mass Destruction (5)
- **Ninja (`NJ`):** Diagonal jumper up to **8 steps**. Hops over friendly and enemy pieces without slashing them; only captures at its landing square.
- **Sniper (`SN`):** Moves and captures in 1 turn across four hollow `3×3` zones (up/down/left/right with each zone's center square removed). Uses a separate turn to fire a **9-step, 8-direction Line-of-Sight shot** that hits the **first piece in the ray** (friend or foe).
- **Nuclear Bomb (`NK`):** Moves 1 square orthogonally (cannot capture by moving). Pays **4,000 coins** to detonate a **5×5 blast**, destroying everything inside except Kings, Aegis-protected pieces, and Behemoth.
- **Behemoth (`EG` / `BH`):** Starts in **Eggs** phase (1 square 8-dir, no captures). Hit it with a Nuclear blast (yours or your opponent's) to evolve it into **Awakened** (1–2 squares 8-dir + capture). Awakened Behemoth can spend **5,000 coins** to fire an **Atomic Line Sweep** in **1 chosen direction** (`UP`, `DOWN`, `LEFT`, or `RIGHT`), burning everything in that ray unless stopped by an Aegis.
- **Saboteur (`SB`):** Moves/captures 1–2 squares orthogonally (cannot normally capture King/Queen). Pays **800 coins** to plant a **hidden mine** within radius 2 (max `3` active mines per player; planting a 4th removes the oldest without detonation). Stepping on any mine (including your own) kills non-Kings; Kings are pushed back 1 square and `SHOCKED` for 1 turn (blocking Teleporter extraction).

### High-Stakes & Mimicry (2)
- **Gambler (`GM`):** Moves 1 square in 8 directions.
  - **Wager Dash (`1,000` coins):** Straight-line dash up to 6 squares; landing on an enemy returns the stake + `1,500` bonus, landing on empty burns the `1,000`.
  - **All-In Strike (`2,000` coins):** Unobstructed strike within radius 2; hitting returns `2,000` stake + `2,000` profit (`4,000` total), missing/blocked burns the `2,000` and inflicts `EXHAUSTED` for the next turn.
- **Mimic (`MM`):** Starts with 1-square 8-direction movement. Capturing a non-Holy enemy copies **only its base movement pattern** (never ranged shots, LoS, or special powers). Capturing an enemy Mimic resets its moveset back to 1-square 8-direction.

---

## Included Tooling

- **Hot-Seat 24×24 Board:** Zoom/pan grid (desktop `Shift+Drag`, mobile pinch-to-zoom & 2-finger pan, responsive bottom tabs on phone screens), move/capture indicators, ability targeting previews, Pawn promotion & Lawyer seizure pickers, combat VFX for Nuke & Behemoth sweeps, and a Chess.com-style post-match result modal.
- **Admin / Debug Panel:** 7 board overlay toggles (Legal Moves, Attack Range, Sniper LoS, X-Ray Mines, Aegis Protection, Threatened Pieces, Combat VFX), per-Banker & bulk coin injector, quick scenario presets (`Prep Wizard`, `Prep Nuke`, `Prep Behemoth`, `Enemy Banker 3.5k`), piece spawner/teleporter/owner-flip, Behemoth phase & Mimic moveset toggles, unlimited Undo/Redo, and JSON scenario Export/Import.
- **Move Analyzer & Time-Travel Replay:** Deterministic classification (`BRILLIANT`, `BEST`, `GOOD`, `INACCURACY`, `MISTAKE`, `BLUNDER`, `DEBUG`) with material/coin delta notes, per-player filtering, and read-only historical board inspection.

---

## Playing Online & Running Locally

- **GitHub Pages:** https://narakaproject.github.io/CheckMad/ (auto-deployed from `main` via GitHub Actions)

```bash
npm install
npm run dev -- --port 5173 --strictPort
```

Open `http://localhost:5173/` in your browser.

### Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Vite dev server |
| `npm test` | Run Vitest mechanical test suites (`tests/`) |
| `npm run build` | Type-check (`tsc -b`) and build production bundle |

---

## Project Layout

```text
src/
├── config/
│   ├── balanceConfig.ts   # Costs, rewards, ranges, and analyzer thresholds
│   └── boardPreset.ts     # 24×24 initial 96-piece layout
├── engine/
│   ├── types.ts           # Core types (18 PieceTypes, actions, snapshots)
│   ├── coords.ts          # A1–X24 coordinate math & distance helpers
│   ├── rules.ts           # Movement, LoS, Aegis, Check & rescue filtering
│   ├── economy.ts         # Banker wallet transactions & payouts
│   ├── validation.ts      # Snapshot invariant checks
│   ├── engine.ts          # Atomic state transitions, Undo/Redo, Replay, JSON I/O
│   └── analyzer.ts        # Tactical move classifier & match summary stats
└── ui/
    ├── Board24x24.tsx     # Interactive 24×24 grid, overlays, and combat VFX
    ├── PlayerPanel.tsx    # Piece inspector, Banker wallets, ability controls
    ├── DebugPanel.tsx     # Sandbox tools, overlays, coin injector, JSON I/O
    ├── MoveLogPanel.tsx   # Move analyzer feed & time-travel controls
    └── VictoryModal.tsx   # End-of-match summary & per-player review actions
tests/                     # Vitest suites covering board, movement, specials, economy & checkmate
docs/                      # Architecture, rule clarifications, test strategy & walkthrough
Blueprint.md               # Authoritative Indonesian design specification
```

---

## License

[MIT](LICENSE)
