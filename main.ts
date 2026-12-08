// Seeded diversified hold with a 5% trailing stop.
//
// Strategy (see STRATEGY.md): buy 33% of total holdings in each of
// ETH, SOL and RAY on its first candle, then hold each position until its
// close falls 5% below its peak close since entry, at which point sell
// 100%. No re-entry, no other trades.
//
// Protocol (agent-fun/btc-ledger/v1): one JSON object per line in, exactly
// one decision line out, in lockstep; stdin closes after the last line.
// Prices are decimal integer strings in pBTC per whole unit. Decisions use
// BigInt only, so no float touches a price. No randomness, no clock, no
// imports, nothing written to stderr.

const STEP_MS = 15 * 60_000;
const SEED_PCT = 33;
// Exit when close * 20 < peak * 19, i.e. close < 95% of peak.
const TRAIL_NUM = 19n;
const TRAIL_DEN = 20n;
const HOLD = '{"action":"hold"}\n';
const PRICE_RE = /^[0-9]{1,20}$/;

/** Per-asset state. `pending` is the order decided on the last line. */
interface AssetState {
  seen: boolean;
  held: boolean;
  exited: boolean;
  peak: bigint;
  pending: { side: 'buy' | 'sell'; t: number } | null;
}

const states = new Map<string, AssetState>();

function stateFor(asset: string): AssetState {
  let s = states.get(asset);
  if (s === undefined) {
    s = { seen: false, held: false, exited: false, peak: 0n, pending: null };
    states.set(asset, s);
  }
  return s;
}

/**
 * One decision for one candle line. An unreadable line is a hold, so the
 * bot stays in lockstep whatever arrives.
 */
function decide(line: string): string {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    asset.length === 0 ||
    asset.length > 20 ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !PRICE_RE.test(open) ||
    !PRICE_RE.test(close)
  ) {
    return HOLD;
  }
  const closePrice = BigInt(close);
  if (closePrice <= 0n) return HOLD;

  const s = stateFor(asset);
  const now = t as number;
  // The order decided on this asset's previous line filled at this
  // candle's open only when this is the very next step. A later line means
  // the asset had no candle at the next step, so the order was rejected
  // and nothing changed.
  if (s.pending !== null) {
    if (now === s.pending.t + STEP_MS) {
      s.held = s.pending.side === 'buy';
      // A buy fills at this candle's open: that is the price actually
      // paid, so the trailing-stop peak starts there, not at the decision
      // candle's close (the close that follows can only raise it, below).
      if (s.held) {
        const openPrice = BigInt(open);
        if (openPrice > 0n) s.peak = openPrice;
      }
    }
    s.pending = null;
  }
  if (s.held && closePrice > s.peak) s.peak = closePrice;

  // Seed: first line of each asset buys 33% of total holdings.
  if (!s.seen) {
    s.seen = true;
    s.pending = { side: 'buy', t: now };
    s.peak = closePrice;
    return `{"action":"buy","pct":${SEED_PCT}}\n`;
  }
  // Trailing stop: 5% below the peak close since entry, sell everything.
  if (s.held && !s.exited && closePrice * TRAIL_DEN < s.peak * TRAIL_NUM) {
    s.exited = true;
    s.pending = { side: 'sell', t: now };
    return '{"action":"sell","pct":100}\n';
  }
  return HOLD;
}

/**
 * Lines of stdin, split on "\n" alone and decoded as UTF-8. A last line
 * with no newline is yielded too; an empty line is a line.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  if (!process.stdout.write(decide(line))) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
