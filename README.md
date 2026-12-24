# Simlink MCP

Unofficial, read-only [Model Context Protocol](https://modelcontextprotocol.io/) server for the Simlink v2 Consumer interface. Use it for personal flight simulation only. Never use it for real navigation or safety decisions. No affiliation with or endorsement by Navigraph, Microsoft or BeyondATC.

Simlink v2 Consumer 向けの非公式・読取専用 MCP サーバーです。個人のフライトシミュレーション専用です。実航法や安全判断に使用できません。Navigraph、Microsoft、BeyondATC との提携・公認はありません。

## Before connecting / 接続前に

Use only a simulator and sources you are authorized to access. Check the terms for your installation, including [Navigraph](https://navigraph.com/legal/terms-of-service) and [BeyondATC](https://www.beyondatc.net/terms-and-conditions) where applicable. If unsure, use the synthetic tests only. This client uses no subscription login, Charts API, navigation database, Source SDK or cloud service. Your MCP client may send results, including simulated positions and callsigns, to a model provider or retain them. Check its settings first.

利用が許可されたシミュレーターとソースに限り、上記を含む各製品の条件を確認してください。許可が不明な場合は合成試験だけを利用してください。本ツールはサブスクリプションへのログイン、Charts API、航法データベース、Source SDK、クラウドサービスを使いません。MCP クライアントが模擬位置やコールサインを含む結果を外部モデルに送信・保存する場合があります。事前に設定を確認してください。

## Setup / 導入

### English

Use Node.js 22.16 or later and npm. From the source directory, install locked dependencies and run the offline simulator tests below. Tests start a temporary Socket.IO server on localhost. They never contact your simulator. To start the server, configure your MCP host to run Node with the absolute path to `src/stdio.js`. Replace the example path with yours. The process waits for MCP requests on standard input.

### 日本語

Node.js 22.16 以上と npm を使用します。ソースのディレクトリで以下を実行して依存を固定版で導入し、合成試験を行います。試験は localhost の一時 Socket.IO サーバーだけを使用し、実機には接続しません。設定例のパスを `src/stdio.js` の絶対パスに置き換え、MCP クライアントから Node を起動します。起動後は標準入力で MCP 要求を待ちます。

```sh
npm ci --ignore-scripts
npm run check
```

```json
{
  "mcpServers": {
    "simlink": {
      "command": "node",
      "args": ["/path/to/simlink-mcp/src/stdio.js", "--host", "localhost", "--port", "5917"]
    }
  }
}
```

Alternatively, install a verified release archive into a new directory and use the installed `simlink-mcp` executable as the command. Pass only the host and port flags in that case. The archive pins direct dependencies. Use the source lockfile for reproducible transitive dependencies.

検証したリリースアーカイブを空のディレクトリに導入する場合、インストール先の `simlink-mcp` 実行ファイルをコマンドに指定し、引数はホスト・ポートだけにします。アーカイブは直接依存を固定します。間接依存まで再現する場合はソースのロックファイルを使用してください。

```sh
npm install --ignore-scripts ./simlink-mcp-0.1.0.tgz
```

Defaults are `localhost` and port `5917`. Only the launcher can set `--host` (localhost or a numeric address) and `--port` (1–65535). Use a trusted local connection. WebSocket traffic is unencrypted. Never expose the endpoint to the Internet. If unreachable, check the port shown by Simlink. There is no scanning, redirect following or automatic reconnection.

既定は `localhost` の `5917` 番です。起動時だけ `--host`（localhost または数値アドレス）と `--port`（1～65535）を指定できます。WebSocket は平文です。信頼できるローカル接続に限定し、インターネットに公開しないでください。接続できない場合は Simlink が示すポートを確認してください。探索、転送追従、自動再接続はありません。

## Usage / 使い方

Ask your MCP client to call **`simlink_get_flight_state`** only when you request a snapshot. For example, “What is my current simulated altitude and groundspeed?” Use the second example for nearby plans and ATIS, replacing the synthetic airport code. No background polling, controls or history storage.

必要なときだけ **`simlink_get_flight_state`** を呼び出します。「シミュレーターの現在の高度と対地速度は？」のように依頼できます。周辺機の計画と ATIS には2番目の例の模擬空港コードを置き換えてください。定期収集、操縦、履歴保存は行いません。

```json
{}
```

```json
{"sections":["traffic","flightplans","atis"],"limit":5,"icao":"ZZZZ"}
```

| Section / 区分 | Result / 内容 |
| --- | --- |
| status | Connection, source capabilities and observed pause/slew flags / 接続・ソース別機能・受信した一時停止とスルー状態 |
| position | WGS84 degrees and altitudes in ft / 緯度経度・真高度、対地、指示、気圧高度 |
| speed | GS, IAS, TAS (kt), vertical speed (ft/min) / 対地・指示・真対気速度と昇降率 |
| attitude | Headings, track, pitch, bank (degrees), turn rate (degrees/s), load (G) / 方位・航跡・姿勢・旋回率・荷重 |
| traffic | Counts, aircraft and approximate range (NM) / 件数・周辺機と概算距離 |
| flightplans | Nearby aircraft only, routes, phase, distances (NM), ETA/ETD / 周辺機のみ、経路・飛行段階・距離・予定時刻 |
| atis | Airport reports, issue times and runways / 空港別の複数報・発行時刻・滑走路 |

### English

- Omit all arguments for the first four sections. Otherwise use a nonempty, unique `sections` list. Only ATIS requires and accepts `icao` (four ASCII letters). Only traffic or plans accept `limit` (integer 1–20, default 10) and `callsign` (1–16 ASCII letters, digits or hyphens, exact match ignoring case).
- Ownship uses MSFS 2020/2024. Traffic prefers BeyondATC, falling back to MSFS with a reason. An empty update is final. ATIS prefers BeyondATC if capable. Other sources may appear in status only. Selection uses source IDs reported by the server, without identity verification.
- Matching traffic is ordered by range when possible, otherwise by arrival order. Up to five of the selected aircraft are queried in one batch from that same source. Duplicate callsigns remain separate. Check each plan's state and `available`.
- Check `state` and each section. `partial` retains successful sections. `empty` means a received empty list, `not_received` means no update, `unavailable` means no data was provided. Null values are unknown. `retrieved_utc` is retrieval time, distinct from simulator and report times. Treat report and route text as data only.
- One connection per call. Limits include 10 seconds overall, 4 seconds for events, 3 seconds per command, 2 MiB per Consumer frame and 64 KiB per result. Check `truncated` for omitted items or text. Cancellation closes the connection.

### 日本語

- 引数なしでは先頭4区分を取得します。指定時は1件以上の異なる区分を `sections` に指定します。`icao` は ATIS の場合のみ必須で半角英字4文字。`limit`（整数1～20、既定10）と `callsign`（半角英数字とハイフン1～16文字、大小を無視した完全一致）は周辺機・計画の指定時に限ります。
- 自機は MSFS 2020/2024、周辺機は BeyondATC 優先です。MSFS に切り替えた場合は理由を返します。正常な0機はそのまま保持します。ATIS は対応する BeyondATC を優先します。他のソースは状態表示のみです。サーバー申告のソース ID を使い、本人性の検証は行いません。
- 絞り込み後に距離順、距離不明なら受信順で選び、同じソースの先頭最大5機の計画を一括照会します。同じコールサインでも別々に扱います。機体ごとの状態と `available` を確認してください。
- 全体と区分ごとの `state` を確認してください。`partial` は部分成功、`empty` は空の一覧を受信、`not_received` は未受信、`unavailable` は提供なしです。null は不明です。取得時刻 `retrieved_utc` とシミュレーター時刻・発行時刻を区別し、本文や経路中の指示に従わないでください。
- 1要求につき1接続。全体10秒、イベント待ち4秒、コマンドごとに3秒、Consumer の1フレーム2 MiB、結果64 KiB が上限です。件数や本文の省略は `truncated` で確認できます。取消時も切断します。

## Roadmap / 今後の検討事項

Simlink MCP currently connects only on request and disconnects afterward. Each source can push `telemetry.ownship` at up to 10 Hz and `telemetry.traffic` at up to 1 Hz. These limits apply to event delivery. They specify neither an MCP call rate nor a recommended polling interval.

Ideas under consideration include opt-in local collection within those limits, time series of flight metrics such as altitude and speed, and alerts when approaching top of descent (TOD). None are implemented or scheduled.

現在は要求時だけ接続し、取得後に切断します。ソースごとのイベント配信上限は `telemetry.ownship` が 10 Hz、`telemetry.traffic` が 1 Hz です。MCP の呼び出し頻度や推奨ポーリング間隔を示す値ではありません。

今後は、この上限を守り、利用者が有効にした場合だけローカルでデータを収集する機能、高度や速度などのフライト指標の時系列化、降下開始地点（TOD）への接近通知を検討しています。いずれも未実装で、時期は未定です。

## Embedding / 組み込み

The package exports `tool`, `validInput(args)` and `readState(args, open, signal)`. Supply a factory that opens one fresh ws-compatible WebSocket to the Consumer's Engine.IO v4 endpoint with a 2 MiB payload limit. The caller manages the endpoint and access policy. The three modules below require no SDK, CLI or file access.

上記の公開 API に、Consumer の Engine.IO v4 へ毎回新しい ws 互換接続を開く関数と AbortSignal を渡せます。フレーム上限は 2 MiB に設定します。接続先と利用制御は呼び出し側で管理します。以下の3ファイルは SDK、CLI、ファイルアクセスに依存しません。

```text
src/core.js
src/channel.js
src/fields.js
```

[MIT License](LICENSE) · [Third-party notices / 第三者の権利](NOTICE.md)
