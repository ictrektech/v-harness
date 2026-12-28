# ViviHarness 桌面版发布

日常发版沿用 ictrek.app/scripts/update_version.sh。推送 vos-v-harness-v<版本> 标签后，VOS 和桌面版并行构建，共用 ictrek.app/VERSION。VOS 包、已签名并通过公证的 Apple 芯片 Mac 安装包、Windows 包和校验文件在同一份草稿中核验后一次公开，再提交 VOS 商店。

已有 VOS 包、需要补发桌面版时，在 main 执行以下命令。等第一条命令返回的运行成功后，再用该运行的数字 ID 执行第二条。两次运行的版本必须一致。

```sh
gh workflow run vos-desktop.yml -R ictrektech/v-harness --ref main
gh workflow run vos-publish-desktop.yml -R ictrektech/v-harness --ref main -f build_run_id=RUN_ID
```

测试标签 vos-desktop-v* 仅生成临时构建，不能用于正式发布。签名作业使用仓库中的 APPLE_P12_BASE64、APPLE_P12_PASSWORD、APPLE_KEY_ID、APPLE_ISSUER_ID 和 APPLE_P8_BASE64。macOS 打包前会通过 `scripts/cua-helper/stage-npm.mjs` 从公开 npm 拉取同版本 `@deepseek-ai/dsh-cua-macos` 里官方预签名并公证的 `DSH Computer Use.app`（核对 sha512、包内摘要、协议 schema 和 Apple 票据后放进 `native/bin`），外层重签时保留 helper 原始签名与票据。测试标签额外对整包跑一遍 sign-harness.py 签名公证并上传签名测试 DMG 供验收，不发布 Release。macOS 包经过 Developer ID 签名和 Apple 公证，Windows 包未签名。

官网读取最新正式 Release，逐项匹配 ViviHarness-<版本>-mac-arm64.dmg、ViviHarness-<版本>-win-x64.exe 和 ViviHarness_<版本>_pull.tar。桌面包可用 SHA256SUMS.txt 校验。上传中断时仅重跑失败的发布作业，保留已签名的文件。相同文件名但摘要不同会停止，不能覆盖旧包。
