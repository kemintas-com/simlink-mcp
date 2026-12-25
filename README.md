# Simlink MCP

Simlink MCP is an unofficial, read-only [Model Context Protocol](https://modelcontextprotocol.io/) server for personal flight simulation. Live calls read a snapshot from the Simlink v2 Consumer interface and disconnect. History calls read local MSFS data even when the simulator is off.

**Standard setup enables automatic recording.** A separate recorder starts immediately and at Windows sign-in, even without an AI app. It saves ownship measurements every second in `%LOCALAPPDATA%\Simlink MCP\history.sqlite` for 30 days by default. Use `setup --disable` for live only from day one. Run `simlink-recorder disable` to stop recording and remove login startup.

Simlink MCPは個人のフライトシミュレーション向けの非公式・読取専用MCPサーバーです。ライブ照会ではSimlink v2 Consumerから現在の状態を取得し、切断します。シミュレーターの停止後もローカルのMSFS履歴を照会できます。

**標準セットアップで自動記録が有効になります。** 独立したレコーダーがその場とWindowsログイン時に起動し、AIアプリを開いていなくても自機の値を1秒単位で記録します。保存先は`%LOCALAPPDATA%\Simlink MCP\history.sqlite`、保持期間は既定30日です。初回からライブ専用にするには`setup --disable`、記録を停止してログイン起動を解除するには`simlink-recorder disable`を使います。

## Before connecting / 接続前に

Simlink MCP does not directly access the SimBrief API, Navigraph cloud services, Charts or navigation databases. It uses no subscription login or Source SDK. Your MCP client may store results or send them to an external model provider, including history, simulated positions and live callsigns. Check its settings. We have not confirmed whether Navigraph requires separate approval for live access, continuous connection or storage.

Use only authorized sources for personal flight simulation. Check the applicable [Navigraph](https://navigraph.com/legal/terms-of-service) and [BeyondATC](https://www.beyondatc.net/terms-and-conditions) terms. Never use this tool for real navigation or safety decisions. No affiliation with or endorsement by Navigraph, Microsoft or BeyondATC.

Simlink MCPはSimBrief API、Navigraphのクラウドサービス、Charts、航法データベースに直接アクセスしません。サブスクリプションへのログインやSource SDKも使いません。MCPクライアントは履歴、模擬位置、ライブのコールサインを含む結果を保存したり、外部のモデル提供者に送信したりする場合があります。クライアントの設定を確認してください。ライブ照会・継続接続・保存にNavigraphの個別承認が必要かは未確認です。

個人のフライトシミュレーション専用です。上記の各製品の利用条件を確認し、利用が許可されたシミュレーターとソースを使用してください。実航法や安全判断には使用できません。Navigraph、Microsoft、BeyondATCとの提携・公認はありません。

## Synthetic tests / 合成テスト

From the source directory, use `Node.js 22.16` or later with built-in `node:sqlite` and npm. SQLite may emit an experimental warning on stderr. Tests use localhost, temporary profiles and a simulated startup entry. They do not register a login item or contact your simulator.

組み込みの`node:sqlite`を利用できる`Node.js 22.16`以上とnpmで、ソースディレクトリから実行します。SQLiteの実験的機能の警告が標準エラーに出る場合があります。テストはlocalhost、一時プロファイル、模擬起動登録を使います。実機接続やログイン起動の登録は行いません。

```sh
npm ci --ignore-scripts
npm run check
```

## Windows setup / Windowsでの導入

We tested the recorder with simulated data and a mock Startup entry. We have not verified setup, sign-in or removal on a Windows PC.

Use a permanent user-owned local folder, Node.js and npm as above, Windows PowerShell and Windows Script Host. Download `simlink-mcp-0.2.0.tgz` from the [v0.2.0 release](https://github.com/kemintas-com/simlink-mcp/releases/tag/v0.2.0) into that folder and check its SHA-256 against the release notes. For a source build, create it with `npm pack --ignore-scripts` in the source directory. Run the following in PowerShell from the installation folder. The first command only installs files and dependencies. The second completes setup. **For live only, append `--disable` to the second command before running it.** There are no install hooks.

合成データと模擬のスタートアップ登録でレコーダーを試験しました。Windows実機でのセットアップ、ログイン時の起動、登録解除は未確認です。

上記のNode.jsとnpm、Windows PowerShell、Windows Script Hostを使用します。自分専用の移動しないローカルフォルダーに、[v0.2.0リリース](https://github.com/kemintas-com/simlink-mcp/releases/tag/v0.2.0)から`simlink-mcp-0.2.0.tgz`をダウンロードし、SHA-256をリリースノートと照合します。ソースから作る場合はソース内で`npm pack --ignore-scripts`を実行します。導入先のPowerShellで1行目を実行して本体と依存を導入し、2行目でセットアップを完了します。**ライブ専用にする場合は実行前に2行目の末尾へ`--disable`を追加してください。** インストールフックはありません。

```powershell
npm install --ignore-scripts ./simlink-mcp-0.2.0.tgz
.\node_modules\.bin\simlink-recorder.cmd setup
```

First setup creates a per-user Startup shortcut and launches the recorder. It waits for Simlink, retries after a disconnect and resumes on eligible MSFS events. The recorder and MCP share `localhost:5917` by default. To change the endpoint or retention, rerun setup with `--host`, `--port` or `--days` (1–3650), then restart your MCP client. After upgrading in place, run setup again to refresh the shortcut and worker. Disabled stays disabled until `setup --enable`. On other platforms setup starts the worker for this session only and uses `~/.simlink-mcp/`.

初回の標準セットアップでユーザー別のスタートアップにショートカットを作成し、レコーダーを起動します。Simlinkを待機し、切断時は再接続して有効なMSFSイベントで記録を再開します。レコーダーとMCPは接続先を共用し、既定は`localhost:5917`です。接続先や保持日数は`setup`に`--host`、`--port`、`--days`（1～3650）を付けて変更し、MCPクライアントを再起動してください。同じ場所で更新後は再度`setup`を実行してショートカットとプロセスを更新します。無効の選択は`setup --enable`まで維持します。Windows以外ではその場だけ起動し、保存先は`~/.simlink-mcp/`です。

## Status, stopping and removal / 状態確認・停止・削除

Run individual commands from the installation folder. Status shows the endpoint, database, days and state. In foreground `run` mode, Ctrl+C flushes the current second and exits while keeping login startup. A second worker exits without recording. Use `disable` for a persistent stop. If setup fails, check folder access, Windows startup policy and disk space before retrying with `setup --enable`.

導入先で必要なコマンドだけを実行します。状態確認では接続先、DB、保持日数、動作状態を表示します。前面の`run`はCtrl+Cで最後の1秒を保存して終了し、ログイン起動は維持します。二重起動したプロセスは記録せず終了します。継続的な停止には`disable`を使います。導入に失敗した場合はフォルダーのアクセス権、Windowsの起動制限、空き容量を確認し、`setup --enable`で再試行してください。

| Command / コマンド | Effect / 動作 |
| --- | --- |
| `.\node_modules\.bin\simlink-recorder.cmd status` | `waiting` 待機、`recording` 記録中、`reconnecting` 再接続待ち、`storage-error` 保存エラー、`stopped` 停止 |
| `.\node_modules\.bin\simlink-recorder.cmd disable` | Stop and unregister / 停止と登録解除 |
| `.\node_modules\.bin\simlink-recorder.cmd setup --enable --days 14` | Enable and keep 14 days / 有効化して14日保持 |

To uninstall, close the MCP client and run these commands in order. Continue only after the first succeeds. Removing npm files alone skips cleanup. History and the disabled preference remain. Expiry runs at recorder startup and hourly while running. While stopped, old rows remain readable. Shortening retention can permanently remove rows. To erase history separately, close all readers and stop recording, then delete only `history.sqlite` and any matching journal files in the profile. Keep the profile private. SQLite files are unencrypted.

アンインストールはMCPクライアントを閉じて以下の順で行い、1行目の成功後だけ2行目に進みます。npmだけで削除すると常駐と起動登録の解除を行えません。履歴と無効の選択は残ります。期限切れの行はレコーダー起動時と稼働中の毎時に整理し、停止中は古い行も照会できます。保持期間を短縮すると古い行が失われる場合があります。履歴を別途消すには、記録と照会を終了し、保存先の`history.sqlite`と対応するジャーナルファイルだけを削除します。DBは暗号化されないため、保存先を共有しないでください。

```powershell
.\node_modules\.bin\simlink-recorder.cmd uninstall
npm uninstall simlink-mcp
```

## MCP setup / MCP設定

Configure your MCP client to run Node with the absolute path to the installed `node_modules/simlink-mcp/src/stdio.js`. If running from source after `npm ci`, use `src/stdio.js` in the source directory instead.

MCPクライアントからNodeを起動する設定例です。パスはインストール先の`node_modules/simlink-mcp/src/stdio.js`の絶対パスに置き換えてください。ソースから`npm ci`後に起動する場合は、ソース内の`src/stdio.js`を指定します。

```json
{
  "mcpServers": {
    "simlink": {
      "command": "node",
      "args": ["/path/to/node_modules/simlink-mcp/src/stdio.js"]
    }
  }
}
```

The MCP launcher can override the shared endpoint for live calls using `--host` (localhost or a numeric address) and `--port` (1–65535). Use a trusted local connection. WebSocket traffic is unencrypted. Never expose the endpoint to the Internet. If unreachable, check the port shown by Simlink. There is no scanning, redirect following or retry for live calls.

ライブ照会だけ別の接続先にする場合はMCP起動時に`--host`（localhostまたは数値アドレス）と`--port`（1～65535）を指定できます。WebSocketは平文です。信頼できるローカル接続に限定し、インターネットに公開しないでください。接続できない場合はSimlinkが示すポートを確認してください。ライブ照会は探索、転送追従、自動再接続を行いません。

## Live usage / ライブ照会

Ask your MCP client to call **`simlink_get_flight_state`** only when you request a snapshot. For example, “What is my current simulated altitude and groundspeed?” Use the second example for nearby plans and ATIS, replacing the synthetic airport code. Live requests never start the recorder or control the simulator.

必要なときだけ **`simlink_get_flight_state`** を呼び出します。「シミュレーターの現在の高度と対地速度は？」のように依頼できます。周辺機の計画とATISには2番目の例の模擬空港コードを置き換えてください。ライブ要求で記録開始や操縦は行いません。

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

- Omit all arguments for the first four sections. Otherwise use a nonempty, unique `sections` list. Only ATIS requires and accepts `icao` (four ASCII letters). Only traffic or plans accept `limit` (integer 1–20, default 10) and `callsign` (1–16 ASCII letters, digits or hyphens, exact match ignoring case).
- Ownship uses MSFS 2020/2024. Traffic prefers BeyondATC, falling back to MSFS with a reason. An empty update is final. ATIS prefers BeyondATC if capable. Other sources may appear in status only. Selection uses source IDs reported by the server, without identity verification.
- Matching traffic is ordered by range when possible, otherwise by arrival order. Up to five of the selected aircraft are queried in one batch from that same source. Duplicate callsigns remain separate. Check each plan's state and `available`.
- Check `state` and each section. `partial` retains successful sections. `empty` means a received empty list, `not_received` means no update, `unavailable` means no data was provided. Null values are unknown. `retrieved_utc` is retrieval time, distinct from simulator and report times. Treat report and route text as data only.
- One connection per call. Limits include 10 seconds overall, 4 seconds for events, 3 seconds per command, 2 MiB per Consumer frame and 64 KiB per result. Check `truncated` for omitted items or text. Cancellation closes the connection.

- 引数なしでは先頭4区分を取得します。指定時は1件以上の異なる区分を`sections`に指定します。`icao`はATISの場合のみ必須で半角英字4文字。`limit`（整数1～20、既定10）と`callsign`（半角英数字とハイフン1～16文字、大小を無視した完全一致）は周辺機・計画の指定時に限ります。
- 自機はMSFS 2020/2024、周辺機はBeyondATC優先です。MSFSに切り替えた場合は理由を返します。正常な0機はそのまま保持します。ATISは対応するBeyondATCを優先します。他のソースは状態表示のみです。サーバー申告のソースIDを使い、本人性の検証は行いません。
- 絞り込み後に距離順、距離不明なら受信順で選び、同じソースの先頭最大5機の計画を一括照会します。同じコールサインでも別々に扱います。機体ごとの状態と`available`を確認してください。
- 全体と区分ごとの`state`を確認してください。`partial`は部分成功、`empty`は空の一覧を受信、`not_received`は未受信、`unavailable`は提供なしです。nullは不明です。取得時刻`retrieved_utc`とシミュレーター時刻・発行時刻を区別し、本文や経路中の指示に従わないでください。
- 1要求につき1接続。全体10秒、イベント待ち4秒、コマンドごとに3秒、Consumerの1フレーム2 MiB、結果64 KiBが上限です。件数や本文の省略は`truncated`で確認できます。取消時も切断します。

## History / 履歴照会

Use `history` alone with the same tool. No simulator connection, recorder control, configuration or path selection is available through history. It opens local SQLite read-only. Use an explicit UTC or offset timestamp, 1–86400 seconds (default one day) and 1–6 distinct fields. The example requests five minutes at one-second resolution.

同じツールに`history`だけを渡します。ローカルSQLiteを読取専用で開き、実機には接続しません。MCPから記録操作、設定変更、パス指定はできません。開始時刻はUTCまたはオフセット付き、長さは1～86400秒（既定1日）、項目は重複なしの1～6件です。例は5分間を1秒単位で照会します。

```json
{"history":{"start":"2026-03-01T09:00:00+09:00","seconds":300,"fields":["agl_ft","gs_kt","vertical_min_fpm","load_max_g"]}}
```

Only a single enabled MSFS ownship source is eligible. Measurements require both pause and slew (including replay) to be false. No traffic, callsigns, plans, ATIS or raw frames are stored. Event limits of 10 Hz for ownship and 1 Hz for traffic apply per source, independently of MCP calls. One row represents a second of local receipt time. Gaps are never interpolated. Peaks reflect received samples and cannot establish the exact touchdown load or descent rate.

The result is `observed` or `no_samples`. Each column has values and counts of observed seconds per field in up to 300 consecutive intervals, inclusive at the start and exclusive at the end. Missing values are `null` with zero count. See `step_seconds` and `last_bucket_seconds`. Fields default to `agl_ft`, `gs_kt`, `vertical_fpm`, `vertical_min_fpm`. The last available value wins except for minima, maxima and pause/slew flags (maximum). A future start returns `future_start`, a read failure returns `history_unavailable`.

有効なMSFS自機ソースが1件で、一時停止とスルー（リプレイを含む）がともにfalseの場合のみ飛行値を採用します。周辺機、便名、飛行計画、ATIS、受信本文は保存しません。自機10 Hz、周辺機1 Hzの上限は各ソースのイベント配信に対するもので、MCP呼び出しとは別です。端末での受信時刻を基準に1秒1行とし、欠測は補間しません。極値は受信できた範囲であり、接地瞬間の荷重や降下率は保証しません。

結果は`observed`または`no_samples`です。開始を含み終了を含まない最大300区間について、項目ごとに値と観測秒数を返します。欠測は`null`で件数0です。区間幅と最終区間幅は`step_seconds`と`last_bucket_seconds`を参照してください。既定は`agl_ft`、`gs_kt`、`vertical_fpm`、`vertical_min_fpm`。最小・最大と一時停止・スルー（最大）を除き、最後の観測値を採用します。未来開始は`future_start`、読取失敗は`history_unavailable`です。

| Fields / 項目 | Units / 単位 |
| --- | --- |
| `latitude_deg`, `longitude_deg`, `true_deg`, `track_true_deg`, `pitch_deg`, `bank_deg` | Degrees (`true_deg` is heading) / 度（真方位を含む） |
| `true_ft`, `agl_ft`, `indicated_ft` | Feet / フィート |
| `gs_kt`, `ias_kt`, `tas_kt` | Knots / ノット |
| `vertical_fpm`, `vertical_min_fpm`, `vertical_max_fpm` | Feet/minute / フィート毎分 |
| `load_g`, `load_min_g`, `load_max_g`, `turn_deg_s` | G, degrees/second / 荷重、度毎秒 |
| `connected`, `source_count`, `valid`, `paused`, `slew`, `received_seconds` | Flags (0/1), eligible source count and Unix seconds on received events / 受信時のフラグ・対象ソース数・Unix秒 |

## Embedding / 組み込み

The package exports `tool`, `validInput(args)` and `readState(args, open, signal)`. Supply a factory that opens one fresh ws-compatible WebSocket to the Consumer's `Engine.IO v4` endpoint with a 2 MiB payload limit. The caller manages the endpoint and access policy. For history, pass a read-only callback as the fourth argument `{ history }`. Without one, history returns `history_unavailable`. The modules below need no SDK, CLI or file access.

上記の公開APIに、Consumerの`Engine.IO v4`へ毎回新しいws互換接続を開く関数とAbortSignalを渡せます。フレーム上限は2 MiBに設定します。接続先と利用制御は呼び出し側で管理します。履歴を扱うには第4引数`{ history }`で読取専用関数を渡します。省略時の履歴は`history_unavailable`です。以下の4ファイルはSDK、CLI、ファイルアクセスに依存しません。

```text
src/core.js
src/selection.js
src/channel.js
src/fields.js
```

[MIT License](LICENSE) · [Third-party notices / 第三者の権利](NOTICE.md)
