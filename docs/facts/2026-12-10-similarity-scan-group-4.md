# CI-5

- Statement: The second similarity scan (G33), run 48577299989 of `similarity-scan.yml`, dispatched on 2026-12-10 on the branch that names the eight sources of group 4 (unpinned there), read all 27 sources and compared 313 files of this repository with them at `min_token_run` 100: 0 hit pairs. The 19 sources pinned after CI-4 were read at their pinned SHAs. The eight newly named repositories were read at their default branch: rgaveiga/optionlab (70 files), mnemox-ai/mnemox-control (45), Scale3-Labs/langtrace (280), ConardLi/easy-dataset (539), esvhd/pypbo (9), hansbuehler/deephedging (44), pymupdf/PyMuPDF (525) and pymupdf/pymupdf4llm (78). The run failed only because those eight were unpinned; the SHAs it read are pinned in `deploy/similarity-sources.yaml`, so no source is left unresolved or unpinned.
- Confidence: high
- Source: the run's job log, https://github.com/RodnaPamet/granivan/actions/runs/48577299989, read with `gh api repos/RodnaPamet/granivan/actions/jobs/<job id>/logs` on 2026-12-10
- Measured: 2026-12-10
- Binds: 0a2
