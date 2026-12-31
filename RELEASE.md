# Simlink MCP `v0.2.1`

## Changes / 変更点

Added English comments on source selection, message framing and history aggregation. Reformatted complex conditions and made setup and request examples easier to find in the README. Behavior and dependencies are unchanged.

コメントの追加と可読性の改善を行いました。ソースの選択、通信フレーム、履歴集計を英語で説明し、複雑な条件式とREADMEの導入手順・照会例を整理しました。挙動と依存関係に変更はありません。

## Recording and history / 記録と履歴

Simlink MCP is an unofficial, read-only MCP server for personal flight simulation. The seven live sections and default snapshot remain available. Standard setup enables automatic recording. An independent recorder starts immediately and at Windows sign-in. It waits for Simlink v2 and records eligible MSFS ownship measurements every second, even with the AI client closed. No traffic, plans or ATIS are stored. The same MCP tool accepts a history-only request for up to 24 hours in at most 300 intervals. Missing values stay null. Recorded peaks cannot establish exact touchdown values.

Simlink MCPは個人のフライトシミュレーション向けの非公式・読取専用MCPサーバーです。ライブ7区分と既定のスナップショットを維持し、標準セットアップで自動記録を有効にします。独立レコーダーはその場とWindowsログイン時に起動します。AIを閉じていてもSimlink v2を待機し、有効なMSFS自機の値を1秒単位で記録します。周辺機、計画、ATISは保存しません。同じMCPツールで履歴だけを最長24時間、最大300区間で照会できます。欠測はnullで、接地瞬間の値は保証しません。

## Installation and privacy / 導入とプライバシー

We tested the recorder with simulated data and a mock Startup entry. We have not verified setup, sign-in or removal on a Windows PC.

Use Node.js 22.16 or later with built-in SQLite and npm. Verify the archive before installing. The default database is `%LOCALAPPDATA%\Simlink MCP\history.sqlite` with 30 days of retention while running. **For live only, add `--disable` to the second command before first setup.** npm installation alone starts nothing. Repeat setup after updating. A disabled preference persists.

合成データと模擬のスタートアップ登録でレコーダーを試験しました。Windows実機でのセットアップ、ログイン時の起動、登録解除は未確認です。

組み込みSQLiteを利用できるNode.js 22.16以上とnpmを使い、導入前に配布物を照合してください。既定の保存先は`%LOCALAPPDATA%\Simlink MCP\history.sqlite`、稼働中の保持期間は30日です。**ライブ専用にする場合は初回から2行目に`--disable`を追加してください。** npm導入だけでは起動しません。更新後もセットアップを再実行します。無効の選択は維持されます。

```powershell
npm install --ignore-scripts ./simlink-mcp-0.2.1.tgz
.\node_modules\.bin\simlink-recorder.cmd setup
```

Use `simlink-recorder disable` to stop and unregister. Run `simlink-recorder uninstall` before npm removal. Both preserve history. See the [README](https://github.com/kemintas-com/simlink-mcp/blob/v0.2.1/README.md) for the local commands and separate history deletion. MCP clients may save or forward results to external models. Whether Navigraph requires separate approval for live access, continuous connection or storage is unconfirmed. Use only authorized sources. Never use for real navigation.

停止と起動登録解除は`simlink-recorder disable`、npm削除の前には`simlink-recorder uninstall`を実行します。どちらも履歴を残します。実行方法と履歴の個別削除は[README](https://github.com/kemintas-com/simlink-mcp/blob/v0.2.1/README.md)を参照してください。MCPクライアントは結果を保存したり外部モデルに送ったりする場合があります。ライブ照会・継続接続・保存にNavigraphの個別承認が必要かは未確認です。利用が許可されたソースだけを使用してください。実航法には使用できません。
