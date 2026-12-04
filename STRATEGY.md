# Strategy — BTC Ledger: Trade 14 Assets, Keep the Most BTC

## What the bot does

A single-asset momentum trader with a wide trailing stop. It holds BTC by
default, enters one position when a real up-move shows up, scales in once the
move confirms, and exits only on the trailing stop. One entry per window.

## Rules

1. **Entry.** Every step, compute each asset's return over the last 12 steps
   (3 hours) and the basket mean (the average of ETH, SOL and RAY). If the best
   asset is up more than +0.30% and the basket is up more than +0.20%, buy 50%
   of total holdings in that asset. The basket filter stops the bot from
   chasing a single asset that is bouncing while the market as a whole is
   falling.
2. **Scale-in.** Once the position's price is more than +1.00% above the entry
   close, buy with the rest of the BTC balance (mirror-computed percentage,
   minimum 20%). The bot then holds the full position.
3. **Exit.** Trailing stop only: sell 100% when the close falls more than
   4.00% below the highest close since entry. No momentum-reversal exit —
   tested, it churns and destroys the score in choppy windows.
4. **Cooldown.** 48 steps (12 hours) after any exit before a new entry can be
   considered.
5. **One entry per window.** After the first entry, no re-entry. Backtests on
   reversed and negated windows show re-entries buy back into falling
   markets and lose more than they gain.
6. **Fallback (prize eligibility).** A prize needs at least one filled trade.
   If nothing has traded by step 216 (of 288), buy 20% of the asset with the
   strongest 24-step return. The same trailing stop protects it.
7. **No fresh entries after step 264** — the last 6 hours are for the position
   to work, not for starting a new one.

## Money math

The bot mirrors the grader's ledger exactly, in integer pBTC (BigInt): total
holdings = BTC balance + every position valued at its latest close, no fee;
buy spend = floor(holdings × pct / 100); fills at the next step's open with a
0.3% fee; sells take the same fee on the proceeds. A pending order is
dropped if its asset has no candle at the fill step (the grader rejects it).
Exact sizing means a buy never fails for insufficient funds and a sell never
asks for more than the position holds.

## Why this shape

The dev window (Dec 1–4) is flat-to-slightly-down for ~240 steps, then rallies
in the last ~48. Fast EMA crossovers whipsawed in the chop (score 0.90–0.94,
15–26 trades, drawdown 6–9%). The winning shape waits for the move, takes
half, adds the rest on confirmation, and lets the trailing stop decide the
exit. Two trades total on the dev window; fees paid 0.0062 BTC.

## Validation (exact-integer replay + official grade-local)

| Window | Score | Final BTC | Worst DD | Trades |
|---|---|---|---|---|
| Dev full (288 steps) | 1.0551 | 1.0744 | 1.80% | 2 |
| Dev half 1 (steps 0–143) | 0.9869 | — | — | 1 |
| Dev half 2 (steps 144–287) | 1.0352 | — | — | 2 |
| Time-reversed dev | 0.9623 | — | — | 2 |
| Sign-negated dev (downtrend) | 0.9319 | 0.9744 | 4.36% | 3 |
| Flat prices | 0.9972 | — | — | 1 |
| Steady −0.10%/step downtrend | 0.9785 | — | — | 2 |

Official `grade-local` (process driver, worktree): score 1.055107, final
1.074438, drawdown 1.7991%, 2 trades, 0 rejected, 864 lines, compliant, L1
reproduced (two runs byte-identical). Dev-board Top 1 at build time was
1.0520 — this entry beats it on the practice window, but the prize is
decided on the Dec 11–14 final window, a different regime, so the parameters
were picked from the flat region of the parameter surface (neighbouring
settings give the same dev score), not from the dev peak.

## Determinism

The bot is a pure function of the lines it receives: no randomness, no clock,
no network, no file I/O. Two runs produce byte-identical action logs.
