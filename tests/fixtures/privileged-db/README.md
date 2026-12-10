# Planted test files for the harness guard

`tests/guards/privileged-db-connections-confined.test.ts` reads each `.txt` file here as
if it were the test file named in the guard's table, and expects one problem. They are
`.txt` so Jest never collects them and the guard's real-repository scan never reads them.
