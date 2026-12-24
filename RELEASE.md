# Simlink MCP v0.1.0

Simlink MCP is an unofficial, read-only MCP server for personal flight simulation. On request, it connects to the Simlink v2 Consumer interface on your simulator PC, reads supported MSFS and BeyondATC data, disconnects and returns the snapshot to your MCP client over stdio. It defaults to `localhost:5917`. You can specify the PC’s IP address at startup.

Simlink MCPは個人のフライトシミュレーション向けの非公式・読取専用MCPサーバーです。要求時だけシミュレーターを動かしているPCのSimlink v2 Consumerに接続し、MSFSやBeyondATCの対応データを取得します。接続を閉じ、結果をstdioでMCPクライアントに返します。既定は`localhost:5917`で、起動時にPCのIPアドレスを指定できます。

> [!IMPORTANT]
> Whether live connections require separate approval from Navigraph remains unconfirmed. If you are unsure whether you have permission, **run only the synthetic tests**.
>
> 実接続にNavigraphの個別承認が必要かは未確認です。利用許可が不明な場合は**合成テストのみ**を実行してください。

## Features and limits / 機能と制限

- Request position, speed, attitude and status by default, or select any combination of these and nearby traffic, nearby flight plans and airport ATIS.
- Get up to 20 aircraft and a single batch of up to five plans from the same source. Empty traffic and missing updates are distinct.
- No background polling, aircraft controls or flight history storage. Simlink MCP does not directly access the SimBrief API, Navigraph cloud services, Charts or navigation databases. Your MCP client may store results or send them to an external model provider.
- No vendor affiliation or endorsement. Never use for real navigation or safety decisions.

- 既定では自機の位置・速度・姿勢と接続状態を取得します。周辺機、その飛行計画、空港のATISを加えた7区分から自由に組み合わせられます。
- 周辺機は最大20機、計画は同じソースの最大5機を一括照会します。0機と未受信を区別します。
- 定期収集、操縦、飛行履歴の保存は行いません。Simlink MCPはSimBrief API、Navigraphのクラウドサービス、Charts、航法データベースに直接アクセスしません。MCPクライアントは結果を保存したり、外部のモデル提供者に送信したりする場合があります。
- 各社との提携・公認はありません。実航法や安全判断には使用できません。

## Getting started / 導入

Use Node.js 22.16 or later and npm. For synthetic tests, extract the v0.1.0 source and follow the [README](https://github.com/kemintas-com/simlink-mcp/blob/v0.1.0/README.md). To install the server, download `simlink-mcp-0.1.0.tgz` into an empty directory, verify its SHA-256 against the GitHub release notes and run the command below there. See the README for connection requirements and client setup.

Node.js 22.16以上とnpmを使用します。合成テストはv0.1.0のソースを展開し、[README](https://github.com/kemintas-com/simlink-mcp/blob/v0.1.0/README.md)に従って実行してください。サーバーを導入するには空のディレクトリに`simlink-mcp-0.1.0.tgz`をダウンロードし、GitHubリリースノートのSHA-256と照合してから、そのディレクトリで以下を実行します。接続条件とクライアント設定はREADMEを参照してください。

```sh
npm install --ignore-scripts ./simlink-mcp-0.1.0.tgz
```
