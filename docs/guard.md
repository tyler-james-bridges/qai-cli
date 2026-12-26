# Check whether a test change loses protection

In a controlled experiment, we weakened a checkout assertion to count links. Both versions passed on healthy code. Only the exact test caught a change from `?plan=team` to `?tier=team`.

Use `qai guard` to ask whether the proposed test would still reject a known failure. Keep your normal build, browser checks and end-to-end tests. They check the application you plan to ship. Guard measures the sensitivity of the tests against a fixed set of failures.

## Run a review

From a full Git checkout with dependencies installed, run:

```sh
npm run guard -- --out ../guard-review
```

Open `review.md` in that directory. Each row names the behavior, where the fault came from and which assertion caught it. `report.json` contains the results and hashes. `repair.json` gives an agent the test path and missed behaviors. The output directory must be new.

The default comparison uses the tests from the reference commit and the current working tree. Pass `--base` and `--candidate` with full Git SHAs to select committed versions of the test file. The implementation and supporting files come from the reviewed reference. Guard substitutes one module at a time in a temporary directory.

| Exit | Meaning | Action |
| --- | --- | --- |
| 0 | The proposed suite caught every configured failure twice. | Review the assertions and continue with normal CI. |
| 1 | A fault survived with every test green. | Give the repair brief to the test author. |
| 2 | Evidence was inconclusive. | Investigate skipped tests, crashes, a failing control or inconsistent results. |
| 3 | Inputs or infrastructure prevented replay. | Check Git history, configuration, dependencies and output paths. |

## Repair a miss

1. Give the agent the behavior and the affected test. Keep a trusted copy of the rules and earlier report.
2. Require a test-only change. Derive the expected behavior from an independent source. For checkout, use the URLs a browser resolves, including their query parameters.
3. Run the same cases against the repaired suite:

```sh
npm run guard -- --against ../guard-review/report.json --out ../guard-recheck
```

`--against` checks the earlier fingerprint, baseline suite and compiled fault hashes. Use the same Node version and `--base`. Inspect `recheck.gained`, `recheck.lost` and `recheck.incomplete` in the new report. A fingerprint detects changed inputs. It cannot authenticate the earlier file. Store that file under reviewer control.

4. Try a second failure the agent did not see. If it exposes a gap, review it independently and retain it as a new case. Start a new baseline after changing the rules. Never count an easier challenge as a repair.

## Add a case

Use [qai.guard.json](../qai.guard.json) as the example. `suite` is a flat CommonJS `node:test` file. `files` maps source paths at `reference` to paths in the test directory. The selected `module` must appear in that map. A `.ts` source needs local TypeScript and is transpiled to CommonJS. Run type checks separately.

Set `equivalent.from` and `equivalent.to` to a reviewed, unique edit that changes the implementation without changing its behavior. Both suites must pass that control too. It exposes some tests that check the source instead of the behavior.

Each case has an `id`, a human-readable `behavior` and either a full `revision` for a historical copy of that module or a unique `replace.from` and `replace.to` for an injected change. Only the module is historical. The rest of the build stays fixed. Set `witness` to require a particular test name to fail when an older module has multiple bugs.

Use trusted code and an isolated runner. Test processes share installed dependencies and host permissions. Temporary copies protect the checkout from ordinary test writes, not malicious code. A repeatable assertion is evidence of detection, not a proof of the assertion's intent. Review each new case and its witness.

## Pull requests

The [workflow](../.github/workflows/qai-guard.yml) runs the proposed test against the base branch's configuration once installed. During initial setup the proposed configuration needs human review. The Actions summary and artifacts are generated locally in the job. Making the job a required check is a repository setting.
