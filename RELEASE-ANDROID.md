# 小林记账 Android 2.3.1

首页可以设置每月工资日和日均预计支出。保存后，首页显示距发薪还有几天、预计还需花多少钱。可以单独调整某一天的预估金额。

## 本地构建

本分支包含移动端、共享同步协议和移动端测试。使用 Node.js 24、JDK 17、Android SDK 36 和 NDK 27.1.12297006。

1. 在项目根目录运行 `npm ci`、`npm run type-check` 和 `node --test tests/*.test.cjs tests/*.test.mjs`。
2. 在 `android/local.properties` 填写本机的 `sdk.dir`。Windows 本地构建脚本中的 SDK 和 JDK 路径需与本机安装位置一致。
3. 本地准备 `android/app/debug.keystore`。覆盖升级到已安装的小林记账时，必须使用同一签名文件。自行生成的新签名适用于独立安装。
4. 在项目根目录用 PowerShell 执行 `.\build-apk.ps1`。构建输出位于 `releases/`，支持 arm64-v8a 和 armeabi-v7a。
