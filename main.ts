// Undervisited Radar — entry point.
//
// The grader mounts one snapshot at /input/<id>.in and expects the
// answer at /output/<id>.out. This reads every .in file it finds in
// the input directory and writes one .out per file, so it also works
// on a folder of local test cases. RADAR_IN / RADAR_OUT override the
// directories for local runs.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PARAMS, rankSnapshot, type Snapshot } from "./model.ts";

const inDir = process.env.RADAR_IN ?? "/input";
const outDir = process.env.RADAR_OUT ?? "/output";
const IN_SUFFIX = ".in";

mkdirSync(outDir, { recursive: true });

const files = readdirSync(inDir)
  .filter((f) => f.endsWith(IN_SUFFIX))
  .sort();
for (const file of files) {
  const raw = readFileSync(join(inDir, file), "utf8");
  const snap = JSON.parse(raw) as Snapshot;
  const ranked = rankSnapshot(snap, PARAMS, raw);
  const id = file.slice(0, -IN_SUFFIX.length);
  writeFileSync(join(outDir, `${id}.out`), JSON.stringify({ ranked }) + "\n");
}
