# Undervisited Radar: Rank the Next Roblox Breakout

[![make.fun · u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![rank](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/ZhangHaozhi001/undervisited-radar/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![reward](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/ZhangHaozhi001/undervisited-radar/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)

An offline program that reads one JSON snapshot of Roblox game records
and writes a ranked shortlist of the games under 25,000 total visits
most likely to pass 100,000 visits within the 30 days after the
snapshot. Built for the make.fun bounty
["Undervisited Radar: Rank the Next Roblox Breakout"](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4).

## How it works

For each test the program reads the snapshot from `/input/<id>.in` and
writes `{"ranked": [...]}` to `/output/<id>.out`. It uses nothing but
the Node.js standard library, no network, and a seeded PRNG, so two
runs over the same snapshot write the same bytes.

The model in `model.ts`:

- **Trend fit.** Each eligible game gets a log-linear fit over the days
  it had visits: a current level (fitted endpoint blended with the
  recent 3-day average), a growth rate shrunk toward zero for short
  histories, and the fit's standard error. A one-day spike that is
  already falling (a recent peak at 4x the game's median day, with the
  last day under 60% of it) has its level and slope discounted, because
  such spikes fade within days.
- **Grower mix.** Most small games are flat or fading, so each game is
  a mix: with a probability from the slope's t-statistic and its
  staying power (favorites share and session length, which is where a
  game's staying power shows) it is a real grower; otherwise it stays
  near its level, fading slowly, with a small chance of a late takeoff
  the snapshot cannot announce.
- **Simulation.** The next 30 days are simulated 500 times per game:
  growth lasts a lognormal-distributed number of days (longer for
  high staying power), then flattens. The share of runs reaching
  100,000 is the game's breakout chance, with the whole platform's
  drift (established games' recent half vs earlier half) shifting
  every game's odds together — dead weeks stall even good trends,
  viral weeks lift them.
- **List building.** The chances sum to an expected breakout count for
  the week. Picks are the highest chances first, and the list length
  maximises the expected DCG score against that count: extra picks
  past the likely number of breakouts only dilute the score. When the
  expected count (with any single game capped at 0.5) is very low, the
  answer is an empty list — some weeks nothing breaks out, and only an
  empty list scores there.

## Fit

The parameters in `model.ts` were fitted on the kit's 12 public
practice snapshots (random search, then hill climbing, against the
contest's own score formula with its 0.2 / 0.4 / 0.6 bars). With the
shipped parameters the program passes all 13 public examples under the
kit's checker: the brief's example at 1.0, the practice weeks at
0.47–0.84, and the three weeks where nothing broke out answered with
an empty list (1.0 each). A worst-case snapshot (340 games, all
eligible and trending) runs in about 0.7 s of the 2 s case cap.

## Run it

```sh
node main.ts          # reads /input/*.in, writes /output/*.out
RADAR_IN=examples/input RADAR_OUT=out node main.ts   # local folders
```
