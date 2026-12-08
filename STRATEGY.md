# BTC Ledger bot — seeded diversified hold + 5% trailing stop

## How it decides

1. **Seed (first candle of each asset).** Buy 33% of total holdings in ETH,
   SOL and RAY. Three seeds of 33% invest 99% of the starting 1 BTC from
   the first step, with no warmup: the practice window's whole rally is
   captured, and no signal is needed to get in.
2. **Hold.** While a position is held, track its peak close since entry.
   The peak starts at the price actually paid: the buy fills at the next
   candle's open, so the baseline is that open (the close that follows can
   only raise it), not the decision candle's close.
3. **Trailing stop (the only exit).** Sell 100% when the close falls more
   than 5% below the peak close (`close * 20 < peak * 19`, exact integer
   math). One exit per asset, no re-entry: in a 72-hour window, buying
   back after a stop is whipsaw churn (re-entry variants backtested worse
   on flat data and added up to 27 trades).
4. **Otherwise hold.** No other signal is used.

## Why this shape

Backtests on the practice window (1–4 Dec 2026, own exact BigInt replica
of the ledger engine, validated against `grade-local` to the pBTC):

- Per-candle momentum (the kit baseline) scores 0.62: 440 trades, 0.232 BTC
  in fees. 15-minute returns mean-revert (lag-1 autocorrelation −0.13 for
  ETH, −0.16 for SOL), so candle signals are noise trading.
- Diversified buy-hold (33% each) scores 1.0544. A slow EMA trend follower
  scores 1.0247 but waits 24 h before its first buy.
- The 5% stop never fires on the practice window's normal pullbacks (worst
  4.73%, RAY), so the score there equals buy-hold. On the time-reversed
  practice window (a −9% grind) it fires near −5% and scores 0.8978 vs
  0.8216 for buy-hold. EMA-gap exits never fire on a smooth grind and were
  rejected.

## Edge cases

- Invalid, empty or zero-price lines are answered `hold`; the bot stays in
  lockstep (one answer per line).
- A pending order counts as filled only when the asset's next line arrives
  exactly one step (15 min) later; a gap means the order was rejected and
  the held flag is unchanged.
- All price comparisons are BigInt integers; no floats, no clock, no
  randomness. Two runs on the same input are byte-identical.
- Node 22, standard library only, single file, no imports, nothing on
  stderr. Run: `node main.ts` (stdin: candle lines, stdout: decisions).

## Practice score

`grade-local` (process driver, kit as downloaded 8 Dec 2026): score
**1.0544 BTC** (final 1.0809 BTC, worst drawdown 2.45%, 3 trades).
Practice scores do not count toward the final places.
