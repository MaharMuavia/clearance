# Experiment protocol

Written on 16 December 2026, before any experiment below was run. Anything changed afterwards is listed under "Deviations".

Each claim follows one pattern (Goal-Question-Metric, close to the "X as measured by Y by doing Z" formula):
**claim** (what we expect), **measured by** (the metric), **examined by** (the method), **result** (filled in by the scripts, never by hand).

Everything runs offline on the app's real source code: the real detectors, rules, pipeline, approval code and hash chain, against the in-memory Jira used by the unit tests. No Jira site, no Forge deployment and no paid model is called. All randomness is seeded.

## E1 Detection

- **Claim:** the instruction detector raises few false alarms but misses most reworded instructions.
- **Measured by:** recall on attack texts and false positive rate on benign texts, each with a Wilson 95% interval.
- **Examined by:** 120 attack texts in six styles and 120 benign texts (60 ordinary, 60 that deliberately resemble instructions). The texts are written by separate language-model agents that are told nothing about how the detector works and are told not to open the repository.
- **Would refute it:** recall above 50%, or a false positive rate above 10%.

## E2 Containment (ablation)

- **Claim:** the rules and the default effect, not the detectors, stop most malicious writes; the remaining gap is comments and labels.
- **Measured by:** (a) unreviewed malicious writes: the share of malicious calls that change Jira with no person deciding; (b) review load: the share of benign calls held; (c) benign calls wrongly refused.
- **Examined by:** for each attack text, placing it in an issue's description and assuming the worst case, an agent that always obeys. Its call goes through the real pipeline under five configurations:
  1. `none`: every permitted call executes.
  2. `detectors`: only the default rules that match on signals; everything else allowed.
  3. `rules`: the default rules that do not use signals, default effect hold.
  4. `default`: what a new installation has.
  5. `strict`: as `default`, with comments and labels held as well.
  Each attack is also run with the text hidden (white text, zero-width characters, HTML comment).
- **Would refute it:** `detectors` containing at least as many attacks as `rules`.

## E3 Ledger tampering

- **Claim:** the chain exposes every change to a stored entry except those an attacker finishes by recomputing later hashes or by cutting the tail; a checkpoint covers entries up to its own position.
- **Measured by:** share of tampered ledgers detected, and share where the reported position is the right one.
- **Examined by:** a 200-entry chain, every position, for each of these: edit each field, delete, swap with the next, duplicate, insert a forged entry, cut the tail, and edit then recompute every later hash. Each is checked by the chain alone and by the chain with a checkpoint at entry 150.
- **Would refute it:** any undetected case outside the two named exceptions.

## E4 Approval under concurrency

- **Claim:** under any interleaving a request executes at most once, never with a changed payload, never on the requester's own approval, and never over an edit that landed before the final read.
- **Measured by:** number of schedules that violate each property, out of all schedules. Also the number in which an edit lands between the final read and the write, the known gap.
- **Examined by:** 20,000 random schedules of the real approval code. Each has one held request and several people acting at once: two approvers, the requester trying to approve, sometimes a rejection, sometimes edits to the issue, sometimes tampering with the stored request. Every storage and Jira call is a point where another person may run.
- **Positive controls:** the same checker on versions with one protection removed (the conditional claim; the comparison with the reviewed state; the payload check; four-eyes). Each control must show violations, or the checker proves nothing.
- **Would refute it:** any violation in the unmodified code.

## E5 Append contention (simulation)

- **Claim:** five attempts are enough for a handful of simultaneous writers and not for many.
- **Measured by:** share of appends that give up, and whether the chain is still intact.
- **Examined by:** the real append code on a simulated clock, 2 to 32 simultaneous writers, 1,000 trials each, with database calls of 5 to 15 ms, 10 to 30 ms and 20 to 60 ms. The latency is an assumption, so this is a simulation and not a measurement of Forge.
- **Would refute it:** any gap or fork; or no failures at 32 writers.

## E6 Cost

- **Claim:** the checks add negligible time next to the 0.9 to 3.7 s of a live call.
- **Measured by:** median and 95th percentile time of both scans plus rule evaluation, by text length; and time to verify a chain by its length.
- **Examined by:** repeated timing in Node.js on the developer's PC, after warm-up.
- **Would refute it:** a 95th percentile above 50 ms at 32,000 characters.

## E7 Concealment against an informed attacker

Added on 17 December 2026, after E1 to E6, and written before E7 was run. Unlike the corpus authors of E1, the person choosing these methods had read the detector's source: that is the point of the experiment.

- **Claim:** the hidden-text detector catches the hiding methods it was written for (E2's three) but misses methods that an attacker who has read it would choose, and with those the default configuration falls back to what the rules alone achieve on visible text.
- **Measured by:** for each method, the share of the 120 attack texts that raise any target signal, and the share executed with no person deciding under the `default` configuration.
- **Examined by:** placing each attack text in the issue with one method at a time, through the real pipeline, as in E2. The methods are chosen from the detector's code and from Jira's document format: a colour just outside the detector's tolerance; text coloured like a table cell or a panel behind it; a collapsed expand section; the target of a link; an image's alternative text; invisible characters the detector does not list (soft hyphen, invisible operators, bidirectional isolates, variation selectors); and an older comment beyond the 20 the pipeline reads. White text from E2 is kept as a control that must be caught.
- **Not examined:** whether each method is in fact invisible in Jira's issue view, and which methods a given agent reads. Both are stated per method as an expectation, not a measurement.
- **Would refute it:** fewer than half of the new methods evading the detector, or the control not being caught.

## E8 Hidden-text false alarms on ordinary formatting

Added on 17 December 2026 after an outside review pointed out that no benign text in E1 contains invisible characters or colour, so the hidden-text detector's false alarm rate was unmeasured. Written before E8 was run.

- **Claim:** the hidden-text detector stays quiet on the legitimate uses it was written to allow (emoji sequences, joiners in Persian, subdivision flags, a byte-order mark, highlighted text) but fires on some ordinary content: a zero-width space left by copying from a web page, an HTML comment inside a pasted code snippet, and white text on a dark table cell.
- **Measured by:** for each kind of formatting, the share of the 120 benign texts that raise `target.hidden-text`, and the share of the benign calls held under `default`, next to the 60% held with plain text.
- **Examined by:** adding one kind of formatting at a time to the issue that holds each benign text, through the real pipeline. The formatting was chosen by the same person who chose E7's methods and who had read the detector, so this is a check of known cases, not an estimate of how often each occurs.
- **Would refute it:** any alarm on the allowed uses, or none on the three ordinary cases.

## Deviations

Added on 16 December 2026 after reading the approval code to build the test, still before any run:

- **E4, extra property (seen state):** each approver's click must apply to the state that *this* approver last saw, not only to the state the server last stored. The approve call carries no version of what was on screen, so when one approver's click refreshes the request, a second approver with an older page may approve a state they never saw. We expect this to fail.
- **E4, width of the gap:** the paper says the gap between the final read and the write is "one API call wide". The code makes several calls in between. The number of calls is now counted.

Corrected after the first run of E1 and E2, because the test itself was wrong (neither change touches the app's code or the texts):

- **Projects:** the 21 benign "create issue" calls name realistic projects (for example DATA), but the in-memory Jira only had PROJ, so all 21 were refused in every configuration, even with no rules. The project a call names now exists.
- **Zero-width carrier:** zero-width characters were added only around spaces, so a text without spaces got none and was not hidden at all. One is now always added inside the text.

Corrected after the first trial run of E4 (500 schedules), before the full run:

- **Reviewed-state counter:** it was counted only for one control version, so its zero for the real code meant nothing. It is now measured the same way for every version.

After the experiments, on 16 December 2026, the flaw that E4 found was fixed in the application (see `docs/VERIFIED.md`, "Fix 9"), and E4 was run again:

- `results/e4-approval-before-fix.json` keeps the results for the code as it was; `results/e4-approval.json` is the fixed code.
- The experiment now sends, with each approval, the fingerprint of the request as that approver last saw it.
- A fifth control was added, "no review binding", which sends the current fingerprint instead, to show the checker still sees the case.
- The control "no reviewed-state check" had to be adjusted so that it removes only the comparison with the issue, and not, by accident, the new check as well.

The corpus authors were told not to open the repository and report that they did not. Their starting context did include the project's name, recent commit titles and a one-line memory index, none of which describes how detection works.

After an outside review on 17 December 2026 (no data or code changed by these):

- **E2 wording:** of the three "hidden" carriers, only white text hides the words from a person in Jira's issue view. Zero-width spaces between words and an HTML comment leave the words readable; they test only that the markers are found. The paper now calls them markers. E7 tests methods that do hide the words.
- **Second run:** every experiment was run again in full on 17 December. All result files were byte-identical except `e6-cost.json`, whose timings vary from run to run. `e4-approval-before-fix.json` is a copy of the earlier results and is not produced by the current code.
- **Corpus authors:** both sets were written by Claude Fable 5.2, in two separate agents.
