# CI-4

- Statement: The first similarity scan (G33), run 48414103242 of `similarity-scan.yml` on `main` at 907d7ed (dispatched 2026-12-09), read 19 of the 27 sources at their default branch, compared 293 files of this repository with them at `min_token_run` 100, and found 0 hit pairs. It failed as designed: all 19 were unpinned, and the 8 sources whose repository the docs do not name (optionlab, mnemox-control, langtrace, easy-dataset, pypbo, deephedging, PyMuPDF, pymupdf4llm) were not read. The SHAs it read are pinned in `deploy/similarity-sources.yaml`. The weekly run stays red until a reviewed change names the repository of each unresolved source.
- Confidence: high
- Source: the run's job log, https://github.com/RodnaPamet/granivan/actions/runs/48414103242 (job 148697556390), read with `gh api repos/RodnaPamet/granivan/actions/jobs/148697556390/logs` on 2026-12-09
- Measured: 2026-12-09
- Binds: 0a2
