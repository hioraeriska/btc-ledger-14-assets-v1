import { createInterface } from "node:readline";

// BTC Ledger bot: single-asset momentum trader, one entry per window.
// Re-implemented from the prose strategy: enter on a real up-move, add the
// rest once the move confirms, exit only on the trailing stop, and fall back
// to a small buy late in the window so the entry always has a filled trade.
// All money math mirrors the grader's ledger in exact integer pBTC (BigInt).

const SCALE = 1000000000000n;
const KEEP_NUM = 9970n;
const KEEP_DEN = 10000n;
const START_CASH = 1000000000000n;

const TICKETS = ["ETH", "SOL", "RAY"];
const ENTRY_LOOKBACK = 12;
const FALLBACK_LOOKBACK = 24;
const ENTRY_MIN_BPS = 30;
const BASKET_MIN_BPS = 20;
const SCALE_GAIN_BPS = 100;
const STOP_DROP_BPS = 400;
const COOLDOWN_STEPS = 48;
const FALLBACK_STEP = 216;
const LAST_ENTRY_STEP = 264;
const ENTRY_PCT = 50;
const FALLBACK_PCT = 20;
const MIN_PCT = 20;
const MAX_PCT = 100;

type Side = "buy" | "sell";
type Pending = { asset: string; side: Side; spend: bigint; qty: bigint; target: number };

let cash = START_CASH;
const qtyHeld = new Map<string, bigint>();
const lastClose = new Map<string, bigint>();
const closeTrail = new Map<string, bigint[]>();
const awaiting: Pending[] = [];

let currentStep = -1;
let lastSeenT = -1;
let traded = false;
let heldAsset = "";
let buyInClose = 0n;
let highClose = 0n;
let toppedUp = false;
let exitedAt = -1;

function positionValue(asset: string): bigint {
  const q = qtyHeld.get(asset) ?? 0n;
  if (q === 0n) return 0n;
  const p = lastClose.get(asset) ?? 0n;
  return (q * p) / SCALE;
}

function totalHoldings(): bigint {
  let sum = cash;
  for (const asset of qtyHeld.keys()) sum += positionValue(asset);
  return sum;
}

function dropExpired(step: number): void {
  for (let i = awaiting.length - 1; i >= 0; i--) {
    if (awaiting[i].target < step) awaiting.splice(i, 1);
  }
}

function settleFills(asset: string, openPrice: bigint, step: number): void {
  for (let i = awaiting.length - 1; i >= 0; i--) {
    const order = awaiting[i];
    if (order.asset !== asset || order.target !== step) continue;
    awaiting.splice(i, 1);
    if (order.side === "buy") {
      const afterFee = (order.spend * KEEP_NUM) / KEEP_DEN;
      const bought = (afterFee * SCALE) / openPrice;
      if (bought === 0n) continue;
      cash -= order.spend;
      qtyHeld.set(asset, (qtyHeld.get(asset) ?? 0n) + bought);
    } else {
      const gross = (order.qty * openPrice) / SCALE;
      const proceeds = (gross * KEEP_NUM) / KEEP_DEN;
      cash += proceeds;
      qtyHeld.set(asset, (qtyHeld.get(asset) ?? 0n) - order.qty);
    }
  }
}

function gainAbove(now: bigint, then: bigint, bps: number): boolean {
  return now * 10000n > then * (10000n + BigInt(bps));
}

function basketAbove(assets: string[], bps: number): boolean {
  let prod = 1n;
  const nows: bigint[] = [];
  const thens: bigint[] = [];
  for (const a of assets) {
    const trail = closeTrail.get(a) ?? [];
    if (trail.length <= ENTRY_LOOKBACK) return false;
    nows.push(trail[trail.length - 1]);
    thens.push(trail[trail.length - 1 - ENTRY_LOOKBACK]);
    prod *= thens[thens.length - 1];
  }
  let acc = 0n;
  for (let i = 0; i < assets.length; i++) acc += nows[i] * (prod / thens[i]);
  return acc * 10000n > prod * BigInt(assets.length) * BigInt(10000 + bps);
}

function returnGreater(a: string, b: string, lookback: number): boolean {
  const ta = closeTrail.get(a) ?? [];
  const tb = closeTrail.get(b) ?? [];
  if (ta.length <= lookback || tb.length <= lookback) return false;
  const na = ta[ta.length - 1];
  const da = ta[ta.length - 1 - lookback];
  const nb = tb[tb.length - 1];
  const db = tb[tb.length - 1 - lookback];
  return na * db > nb * da;
}

function enterPosition(asset: string, close: bigint, step: number, pct: number): string {
  const e = totalHoldings();
  const spend = (e * BigInt(pct)) / 100n;
  let reserved = 0n;
  for (const o of awaiting) if (o.side === "buy") reserved += o.spend;
  if (spend <= 0n || spend > cash - reserved) return `{"action":"hold"}`;
  awaiting.push({ asset, side: "buy", spend, qty: 0n, target: step + 1 });
  traded = true;
  heldAsset = asset;
  buyInClose = close;
  highClose = close;
  toppedUp = false;
  return `{"action":"buy","pct":${pct}}`;
}

function decide(asset: string, close: bigint, step: number): string {
  const held = qtyHeld.get(asset) ?? 0n;
  if (heldAsset === asset && held > 0n) {
    if (close > highClose) highClose = close;
    if (!toppedUp && close * 10000n > buyInClose * BigInt(10000 + SCALE_GAIN_BPS)) {
      const e = totalHoldings();
      let pct = Number((cash * 100n) / e);
      if (pct < MIN_PCT) pct = MIN_PCT;
      if (pct > MAX_PCT) pct = MAX_PCT;
      const spend = (e * BigInt(pct)) / 100n;
      let reserved = 0n;
      for (const o of awaiting) if (o.side === "buy") reserved += o.spend;
      if (spend > 0n && spend <= cash - reserved) {
        awaiting.push({ asset, side: "buy", spend, qty: 0n, target: step + 1 });
        toppedUp = true;
        return `{"action":"buy","pct":${pct}}`;
      }
    }
    if (close * 10000n < highClose * BigInt(10000 - STOP_DROP_BPS)) {
      awaiting.push({ asset, side: "sell", spend: 0n, qty: held, target: step + 1 });
      exitedAt = step;
      heldAsset = "";
      highClose = 0n;
      toppedUp = false;
      return `{"action":"sell","pct":100}`;
    }
    return `{"action":"hold"}`;
  }

  const fresh = !traded && step <= LAST_ENTRY_STEP && (exitedAt < 0 || step >= exitedAt + COOLDOWN_STEPS);
  if (fresh && step >= ENTRY_LOOKBACK) {
    const others = TICKETS.filter((t) => t !== asset);
    const trail = closeTrail.get(asset) ?? [];
    if (trail.length > ENTRY_LOOKBACK) {
      const now = trail[trail.length - 1];
      const then = trail[trail.length - 1 - ENTRY_LOOKBACK];
      const best = others.every((o) => returnGreater(asset, o, ENTRY_LOOKBACK));
      if (best && gainAbove(now, then, ENTRY_MIN_BPS) && basketAbove(TICKETS, BASKET_MIN_BPS)) {
        return enterPosition(asset, close, step, ENTRY_PCT);
      }
    }
    if (step >= FALLBACK_STEP) {
      const trail24 = closeTrail.get(asset) ?? [];
      if (trail24.length > FALLBACK_LOOKBACK) {
        const strongest = others.every((o) => returnGreater(asset, o, FALLBACK_LOOKBACK));
        if (strongest) return enterPosition(asset, close, step, FALLBACK_PCT);
      }
    }
  }
  return `{"action":"hold"}`;
}

const lines = createInterface({ input: process.stdin, terminal: false });
lines.on("line", (raw: string) => {
  try {
    const parsed = JSON.parse(raw) as { asset: string; t: number; open: string; close: string };
    const asset = parsed.asset;
    const stamp = parsed.t;
    if (stamp !== lastSeenT) {
      currentStep += 1;
      lastSeenT = stamp;
    }
    dropExpired(currentStep);
    settleFills(asset, BigInt(parsed.open), currentStep);
    const close = BigInt(parsed.close);
    lastClose.set(asset, close);
    const trail = closeTrail.get(asset) ?? [];
    trail.push(close);
    closeTrail.set(asset, trail);
    process.stdout.write(decide(asset, close, currentStep) + "\n");
  } catch {
    process.stdout.write(`{"action":"hold"}\n`);
  }
});
lines.on("close", () => process.exit(0));
