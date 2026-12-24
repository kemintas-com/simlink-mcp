# Simlink MCP v0.1.0 — Draft / 下書き

> **Unreleased.** Only the source preview is available. The formal release is on hold.
>
> **未リリースです。** ソースコードのみ先行公開し、正式リリースは保留しています。

An unofficial, read-only MCP stdio server for personal flight simulation with the Simlink v2 Consumer interface. No vendor affiliation. Never use for real navigation.

- Ask for a snapshot of ownship position, speed and attitude, source status, nearby traffic, nearby flight plans or airport ATIS.
- Get up to 20 aircraft and a single batch of up to five plans from the selected traffic source. Empty traffic and missing updates are distinct.
- Each call opens one connection and closes it after use. No polling, aircraft controls or saved flight history.

Follow the [README](README.md) to run synthetic tests with Node.js 22.16+. Whether Navigraph approval is required for live connections is unconfirmed. Run only synthetic tests until you verify permission.

## 日本語

Simlink v2 Consumer に対応した個人のフライトシミュレーション向け非公式・読取専用の MCP stdio サーバーです。各社との提携はありません。実航法には使用できません。

- 要求時に自機の位置・速度・姿勢、接続状態、周辺機、その飛行計画、空港の ATIS を選んで取得できます。
- 周辺機は最大20機、計画は同じソースの最大5機を一括照会します。0機と未受信を区別します。
- 要求ごとに1回接続し、使用後に切断します。定期収集、操縦、飛行履歴の保存は行いません。

Node.js 22.16 以上で [README](README.md) に従って合成テストを実行できます。実接続に Navigraph の承認が必要かは未確認です。接続許可を確認するまでは合成テストのみに限定してください。
