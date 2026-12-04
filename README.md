# BTC Ledger: Trade 14 Assets, Keep the Most BTC

[![make.fun](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/hioraeriska/btc-ledger-14-assets-v1/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/hioraeriska/btc-ledger-14-assets-v1/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

## About

A single-asset momentum trader for the BTC Ledger bounty. It holds BTC by
default, enters one position when a real up-move shows up (best asset +0.30%
over 3h, basket +0.20%), scales in once the move confirms (+1.00%), and exits
only on a wide 4.00% trailing stop. A small fallback buy guarantees the
prize bar (at least one filled trade) if no signal appears by step 216. Exact
integer (BigInt) ledger mirroring for sizing; deterministic — two runs give
byte-identical action logs.

Dev-window backtest (grade-local, official harness): score **1.0551**, final
BTC **1.0744**, worst drawdown **1.80%**, **2 trades**. See `STRATEGY.md`
for the full rules and validation table.
