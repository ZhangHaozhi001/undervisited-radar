// Undervisited Radar: rank small Roblox games by how likely they are to
// pass 100,000 total visits within 30 days of the snapshot.
//
// Most small games are flat or fading, and a noisy two-week trend does
// not change that. So each eligible game (visits < 25,000) is treated
// as a mix: with some chance it is a real grower whose trend continues
// for a while and then flattens, and with the rest it stays near its
// current level (a few flat games still take off late). Simulating the
// next 30 days under that mix gives a breakout chance per game. The
// chances are summed into an expected breakout count for the week,
// which sets how long the answer list should be: extra picks past the
// likely number of breakouts only dilute the score, and a week whose
// expected count is tiny is called empty, because some weeks nothing
// breaks out and only an empty list scores there.

export interface GameRec {
  id: string;
  visits: number;
  favorites: number;
  avg_session_min: number;
  days_since_release: number;
  daily_visits: number[];
}

export interface Snapshot {
  snapshot_date?: string;
  games: GameRec[];
}

export interface Params {
  shrinkK: number;     // slope shrinkage: fitted slope * nz / (nz + shrinkK)
  sigmaR0: number;     // extra growth-rate uncertainty on top of the fit error
  durMedian: number;   // median days the growth lasts
  durBeta: number;     // how much staying power stretches the duration
  durSigma: number;    // spread of the growth duration (log scale)
  weekGamma: number;   // how strongly the platform drift scales growth rates
  oddsGamma: number;   // how strongly the platform drift scales the final odds
  growC0: number;      // grower-mix logit: constant
  growCT: number;      // grower-mix logit: weight of the slope t-statistic
  growCZ: number;      // grower-mix logit: weight of staying power
  launchC0: number;    // grower-mix logit for a game with < 3 days of data
  launchCL: number;    // its weight of log level
  launchR: number;     // assumed growth rate for such a game
  launchSigma: number; // its spread
  takeProb: number;    // chance a flat game takes off after the snapshot
  takeRate: number;    // growth rate of such a late takeoff
  fadeRate: number;    // daily fade of a flat game's level
  levelNoise: number;  // uncertainty of the current level (log scale)
  dayNoise: number;    // day-to-day wiggle around the trend (log scale)
  emptyLambda: number; // expected breakouts under which the week is called empty
  draws: number;       // simulation runs per game
}

// Fitted on the kit's 12 practice snapshots (see the fit notes in the
// README): a random search over the ranges in fit.ts, then hill
// climbing. Scores on the practice weeks are listed in the README.
export const PARAMS: Params = {
  shrinkK: 5.201,
  sigmaR0: 0.0854,
  durMedian: 19.74,
  durBeta: 0.294,
  durSigma: 0.705,
  weekGamma: 2.841,
  oddsGamma: 8.884,
  growC0: -2.938,
  growCT: 0.703,
  growCZ: 0.165,
  launchC0: -2.693,
  launchCL: 1.088,
  launchR: 0.243,
  launchSigma: 0.106,
  takeProb: 0.0599,
  takeRate: 0.111,
  fadeRate: 0.0594,
  levelNoise: 0.321,
  dayNoise: 0.0994,
  emptyLambda: 1.196,
  draws: 500,
};

// Small deterministic PRNG (mulberry32) plus a string hash, so two runs
// over the same snapshot write the same bytes.
export function hashStr(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeNormal(rng: () => number): () => number {
  let spare: number | null = null;
  return () => {
    if (spare !== null) {
      const v = spare;
      spare = null;
      return v;
    }
    let u = 0;
    while (u === 0) u = rng();
    const v = rng();
    const r = Math.sqrt(-2 * Math.log(u));
    spare = r * Math.sin(2 * Math.PI * v);
    return r * Math.cos(2 * Math.PI * v);
  };
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-Math.max(-12, Math.min(12, x))));
}

export interface Feat {
  id: string;
  visits: number;
  need: number;   // visits still needed to reach 100,000
  level: number;  // fitted visits on the last snapshot day
  slope: number;  // fitted growth per day (log scale), shrunk
  se: number;     // standard error of the fitted slope
  nz: number;     // days with visits > 0
  z: number;      // staying power from favorites share and session length
}

export function gameFeat(g: GameRec, params: Params): Feat {
  const dv = g.daily_visits;
  const m = dv.length;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < m; i++) if (dv[i] > 0) pts.push([i, Math.log(dv[i])]);
  const nz = pts.length;
  let level = 0;
  let slope = 0;
  let se = 0.09;
  if (nz === 1) {
    const only = Math.exp(pts[0][1]);
    level = pts[0][0] === m - 1 ? only : only * 0.3;
  } else if (nz >= 2) {
    let mx = 0;
    let my = 0;
    for (const [x, y] of pts) {
      mx += x;
      my += y;
    }
    mx /= nz;
    my /= nz;
    let den = 0;
    let num = 0;
    for (const [x, y] of pts) {
      den += (x - mx) * (x - mx);
      num += (x - mx) * (y - my);
    }
    const rawSlope = den > 0 ? num / den : 0;
    const intercept = my - rawSlope * mx;
    if (nz >= 3 && den > 0) {
      let rss = 0;
      for (const [x, y] of pts) {
        const e = y - (intercept + rawSlope * x);
        rss += e * e;
      }
      se = Math.sqrt(rss / Math.max(1, nz - 2) / den);
    }
    slope = rawSlope * (nz / (nz + params.shrinkK));
    const fitEnd = Math.exp(intercept + rawSlope * (m - 1));
    const mean3 = (dv[m - 1] + dv[Math.max(0, m - 2)] + dv[Math.max(0, m - 3)]) / 3;
    // Blend the fitted endpoint with the plain recent average: the fit
    // chases a one-day spike, the average lags a real takeoff.
    level = Math.sqrt(Math.max(fitEnd, 0.01) * Math.max(mean3, 0.01));
    // A spike that is already falling: one of the last three days
    // towers over the game's usual level (4x its median day) and the
    // last day kept less than 60% of that peak. Such spikes fade
    // within days, so distrust both the level and the slope they made.
    if (nz >= 5) {
      const peak3 = Math.max(dv[m - 1], dv[m - 2], dv[m - 3]);
      const sorted = [...dv].sort((a, b) => a - b);
      const medianDay = sorted[Math.floor(sorted.length / 2)];
      if (peak3 > 4 * Math.max(medianDay, 1) && dv[m - 1] < 0.6 * peak3) {
        level *= Math.pow(dv[m - 1] / peak3, 0.5);
        slope *= 0.3;
      }
    }
  }
  const favR = g.favorites / Math.max(1, g.visits);
  let z = (favR - 0.055) / 0.03 + (g.avg_session_min - 14) / 8;
  z = Math.max(-2, Math.min(2.5, z));
  return { id: g.id, visits: g.visits, need: 100000 - g.visits, level, slope, se, nz, z };
}

// Platform drift: how the established games' recent half compares with
// their earlier half. Viral weeks drift up, dead weeks drift down.
export function platformDrift(games: GameRec[]): number {
  const ratios: number[] = [];
  for (const g of games) {
    if (g.visits < 25000) continue;
    const dv = g.daily_visits;
    const half = Math.floor(dv.length / 2);
    if (half < 1) continue;
    let early = 0;
    let late = 0;
    for (let i = 0; i < half; i++) early += dv[i];
    for (let i = half; i < dv.length; i++) late += dv[i];
    ratios.push((late + 1) / (early + 1));
  }
  if (ratios.length === 0) return 1;
  ratios.sort((a, b) => a - b);
  return ratios[Math.floor(ratios.length / 2)];
}

export interface Scored {
  id: string;
  p: number;      // breakout chance
  median: number; // median simulated visits after 30 days
}

export function breakoutChance(f: Feat, drift: number, params: Params, seed: number): Scored {
  if (f.nz === 0 || f.level <= 0) return { id: f.id, p: 0, median: f.visits };
  const weekScale = Math.pow(Math.max(drift, 0.05), params.weekGamma);
  const durMed = params.durMedian * Math.exp(params.durBeta * f.z);

  let growW: number;
  let rMean: number;
  let rSd: number;
  if (f.nz < 3) {
    growW = sigmoid(params.launchC0 + params.launchCL * Math.log10(Math.max(f.level, 1) / 300));
    rMean = params.launchR * weekScale;
    rSd = params.launchSigma;
  } else {
    const tStat = Math.max(-4, Math.min(6, f.slope / Math.max(f.se, 0.02)));
    growW = sigmoid(params.growC0 + params.growCT * tStat + params.growCZ * f.z);
    rMean = Math.max(-0.04, Math.min(0.34, f.slope)) * weekScale;
    rSd = Math.sqrt(f.se * f.se + params.sigmaR0 * params.sigmaR0);
  }

  // Per-call constant growth factors (the same Math.exp values the
  // loops below used to recompute every day; hoisting them changes
  // no result, only the time the simulation takes).
  const expTake = Math.exp(params.takeRate);
  const expFade = Math.exp(-params.fadeRate);

  // Cheap impossibility check: even a lucky run at the top of the
  // growth range, or a takeoff on day 2, cannot reach 100,000.
  {
    const rHi = Math.min(rMean + 3 * rSd, 0.36);
    const expRHi = Math.exp(rHi);
    let lv = f.level * Math.exp(3 * params.levelNoise);
    let bound = 0;
    for (let t = 1; t <= 30; t++) {
      lv *= expRHi;
      bound += lv;
    }
    let lv2 = f.level * Math.exp(3 * params.levelNoise);
    let bound2 = 0;
    for (let t = 1; t <= 30; t++) {
      if (t >= 2) lv2 *= expTake;
      bound2 += lv2;
    }
    if (f.visits + Math.max(bound, bound2) * 1.3 < 100000) {
      return { id: f.id, p: 0, median: f.visits };
    }
  }

  const rng = mulberry32(seed);
  const gauss = makeNormal(rng);
  const sums: number[] = [];
  let hits = 0;
  for (let s = 0; s < params.draws; s++) {
    const startLevel = f.level * Math.exp(params.levelNoise * gauss());
    let sum = 0;
    if (rng() < growW) {
      const r = rMean + rSd * gauss();
      const dur = Math.exp(Math.log(durMed) + params.durSigma * gauss());
      const expR = Math.exp(r);
      let level = startLevel;
      for (let t = 1; t <= 30; t++) {
        if (t <= dur) level *= expR;
        sum += level * Math.exp(params.dayNoise * gauss());
      }
    } else {
      // Flat branch: the level fades slowly, with a small chance of a
      // late takeoff that nothing in the snapshot announces.
      const takeoff = f.level >= 60 && rng() < params.takeProb;
      const takeDay = 2 + Math.floor(rng() * 15);
      let level = startLevel;
      for (let t = 1; t <= 30; t++) {
        if (takeoff && t >= takeDay) level *= expTake;
        else level *= expFade;
        sum += level * Math.exp(params.dayNoise * gauss());
      }
    }
    sums.push(f.visits + sum);
    if (f.visits + sum >= 100000) hits++;
  }
  sums.sort((a, b) => a - b);
  let p = hits / params.draws;
  // The whole platform's drift shifts every game's odds together:
  // dead weeks make even good trends stall, viral weeks lift them.
  if (p > 0 && p < 1) {
    const odds = (p / (1 - p)) * Math.pow(Math.max(drift, 0.05), params.oddsGamma);
    p = odds / (1 + odds);
  }
  return { id: f.id, p, median: sums[Math.floor(sums.length / 2)] };
}

export function scoreGames(snap: Snapshot, params: Params, seedText: string): Scored[] {
  const drift = platformDrift(snap.games);
  const base = hashStr(seedText);
  const out: Scored[] = [];
  for (const g of snap.games) {
    if (g.visits >= 25000) continue;
    const f = gameFeat(g, params);
    out.push(breakoutChance(f, drift, params, (base ^ hashStr(g.id)) >>> 0));
  }
  return out;
}

// DCG weights and their prefix sums, for the list-length choice.
const W: number[] = [];
const DCUM: number[] = [0];
for (let i = 1; i <= 12; i++) {
  const w = 1 / Math.log2(i + 1);
  W.push(w);
  DCUM.push(DCUM[i - 1] + w);
}
function dcg(n: number): number {
  const lo = Math.floor(Math.min(n, 12));
  const frac = Math.min(n, 12) - lo;
  return DCUM[lo] + (frac > 0 && lo < 12 ? frac * W[lo] : 0);
}

export function rankSnapshot(snap: Snapshot, params: Params, seedText: string): string[] {
  const scored = scoreGames(snap, params, seedText);
  let lambda = 0;
  let lambdaCapped = 0;
  for (const s of scored) {
    lambda += s.p;
    lambdaCapped += Math.min(s.p, 0.5);
  }
  // Calling a week empty is a judgement about a whole field of games;
  // with only a handful of eligible games the total chance is small
  // even when one of them is a strong pick, so never call it there.
  // The capped sum keeps one overrated game from holding the call up.
  if (lambdaCapped < params.emptyLambda && scored.length >= 20) return [];
  const cand = scored
    .filter((s) => s.p > 0)
    .sort((a, b) => b.p - a.p || b.median - a.median || (a.id < b.id ? -1 : 1));
  // Expected score of a list of length k: the picks earn their chances
  // at their ranks, divided by the DCG of max(k, expected breakouts).
  const tHat = Math.min(lambda, 10);
  let bestK = 1;
  let bestE = -1;
  let num = 0;
  for (let k = 1; k <= Math.min(10, cand.length); k++) {
    num += W[k - 1] * cand[k - 1].p;
    const e = num / dcg(Math.max(k, tHat));
    if (e > bestE) {
      bestE = e;
      bestK = k;
    }
  }
  return cand.slice(0, bestK).map((s) => s.id);
}
