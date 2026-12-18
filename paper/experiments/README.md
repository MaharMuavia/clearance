# Experiments for the paper

`PROTOCOL.md` states each claim, its measure and what would refute it, and lists every later correction. `data/` holds the two sets of texts, `results/` the raw output.

Run everything from the repository root (one to four minutes depending on the machine, offline, no Jira site and no paid model):

```
npx vitest run --config paper/experiments/vitest.config.mts
```

Results are the same on every run except the timings in `e6-cost.json`. The files named `*-before-fix.json` are copies of results for earlier code and are not produced by a run.
