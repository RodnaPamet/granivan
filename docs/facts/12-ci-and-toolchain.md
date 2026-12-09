## 12. CI and toolchain

| Id | Fact | Confidence | Source | Binds |
| --- | --- | --- | --- | --- |
| CI-1 | Node.js 26 is the Active LTS line ("Lithium"); 26.14.0 was released on 2026-11-30. Node 24 ("Krypton") is the previous LTS line. Read on 2026-12-09. | high | https://nodejs.org/dist/index.json | 0a |
| CI-2 | typescript-eslint 8.75.0 declares `typescript >=4.8.4 <6.1.0` as its peer range, so TypeScript 7.0, npm's `latest` tag on 2026-12-09, is outside it; 6.0.3 is the newest version inside it. | high | the npm registry, `npm view typescript-eslint@8.75.0 peerDependencies` | 0a |
