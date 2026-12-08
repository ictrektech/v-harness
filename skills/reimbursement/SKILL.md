---
name: reimbursement
description: "把发票、行程单整理成公司《费用报销单》并交付。用户提到报销、发票、行程单、报销单时触发。"
---

# 费用报销单

四步，每步一条命令。入口（在 `~/workspace` 根目录执行）：
`python3 /opt/v-harness/skills/reimbursement/scripts/reimbursement.py <命令>`

除下面四步外，不要发明任何额外调用。

## 第一步：看开关

```bash
status
```

`recognition=local` → 第二步走 V-Lens；`cloud` → 第二步走模型读图。
开关和模型归用户，agent 禁止用 `config --recognition` 自行切换。

## 第二步：识图

- **local**：`add <文件>`。CLI 一条命令到底：铁路票自动解内嵌 XML 出全字段；普通发票走 V-Lens（最多两次调用）；缺关键字段报错不入库。
- **cloud**：所有 PDF 各跑一次 `text <文件>`，所有图片并行 `read_image`。
  text 输出里能读到「发票号码」「价税合计」→ 直接从文本解析；
  读不到 → `extract <文件>` 解内嵌 XML；连内嵌 XML 都没有才 `skill(office)` + `office_render`。
  字段齐了，下一轮把所有 `add --fields '<json>'` 一次发完。
- 非发票（行程单等）：`add <文件> --kind attachment`，不识别。
- 每张票发一句回执：“第 N 张：商家，¥金额，票型。”

## 第三步：填表

- `subjects` 拿科目清单；缺的部门/类别/页数合并成**一条**消息问一次。
- `fill [--app <id>]` 生成 xlsx；有错误逐条报告。

## 第四步：展示

`present` 文件；`voffice.mjs upload <xlsx>` 后 `open <文件名>`，把链接原样给用户。

## 红线

- 同一失败最多重试一次，第二次停下报告，禁止换第三条路。
- 不用 `ls`/`cat`/`grep` 翻状态，`status` 一条看全；查重交给 CLI，不要人工比对。
- 部门/类别默认取：用户说的 > config 默认 > 上一笔；取不到在第三步一起问。
