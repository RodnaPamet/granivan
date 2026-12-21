# IB-38

- Statement: IBKR's "Host and Ports Documentation" (last updated 2026-04-27) lists the servers TWS and IB Gateway reach: the trading back end on port 4000 (market data) and 4001 (login and orders, SSL), one set per region, each a primary and two backups: US East `ndc1.ibllc.com`, `ndc1-hb1.ibllc.com`, `ndc1-hb2.ibllc.com`; US Central `cdc1…`; Europe `zdc1…`; Hong Kong `hdc1…`; Singapore `sdc1…`; China `mcgw1….ibllc.com.cn`; and on 443 the automatic update (`download.interactivebrokers.com`, `download2.interactivebrokers.com`), the cloud settings store (`s3.amazonaws.com`), `api.ibkr.com` and the websites. No server is named for paper alone or for live alone: a paper username logs in to the same regional set as a live one, so the paper binding is held by the username and `TRADING_MODE=paper`, never by the host. Which region serves this account is not a fact yet: it is known only after the owner's first login (OA-1). `deploy/egress/vault.yaml` allows the US East, US Central and Europe sets on 4000 and 4001 for ibgw-paper until then.
- Confidence: high
- Source: https://www.interactivebrokers.com/download/IB-Host-and-Ports.pdf (last updated 2026-04-27, read 2026-12-21)
- Measured: 2026-12-21
- Binds: 1b0, 7b, G29
