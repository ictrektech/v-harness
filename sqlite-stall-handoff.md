# 交接：sqlite cold.spec 归档循环冻结排查（未解）

> 2026-12-14 晚。给接手的人：这个问题已排查 3 小时、14 轮实验，下面是全部已确证的事实、已排除的假设、和下一步。**工作树里与此相关的探针已全部还原**（`packages/session/session-persistence-sqlite/` 干净），只有 `tests/cold.spec.ts` 尚有一处未还原的 journal_mode 探针（见下）。

## 这是什么问题

`packages/session/session-persistence-sqlite/tests/cold.spec.ts` 的
**「pages candidate batches larger than 32 Sessions and reports candidate scan failures」**
单测（本仓库合并上游 v0.3.0-rc.1 后唯一没解释的真失败；src 与上游逐字节一致、测试与上游一致，上游 CI 绿）：

- 测试写 33 个会话，开一个 `coldAfterDays: 7` 的 store，期望归档循环最终把 34 个会话全部转冷。
- **实际**：归档循环处理 16~19 个后**永久冻结**，`expect.poll` 等到超时，count 停在 15~19（多轮运行停点不同：8/14/15/16/17/19 都出现过）。
- 冻结期间：无任何报错、`reportArchive` 回调零调用、循环不打日志。
- fixture 里第二个 store（`seed`，负责写行，从不关闭）一直活在同一进程里，两个连接指向同一个 DB 文件。

## 已确证的事实（探针实验得出）

1. **冻结 = worker 线程被同步阻塞**。证据：挂在 `unref` 的 3 秒看门狗 timer 全部不触发（线程活着 timer 必触发）；vitest 主线程的超时才把测试判死。所以卡点是**同步调用**，不是「promise 永不 resolve」。
2. 卡点在 `archiveSession`（cold.ts）/`archiveCandidate`（sqlite.ts）内部，随探针时序漂移：
   - 卡在 `acquireWriteLease` 之后、`commit` 之前（= archiveSession 区域）；
   - 卡在 `compress-start` 之后（= 异步 zstd 压缩，`promisify(zstdCompress)`，zlib 流实现，占 libuv 线程池）;
   - 卡在 `read()` 的 `await this.database()` 之后（= DEFERRED 读事务的同步 SQLite 调用区）。
3. **经验性修复（二分实验）**：把 `compress` 换成 `zstdCompressSync` + 把 `rm(staging)`/`rm(destination)` 换成 `rmSync` → 测试**通过**。只换 compress（保留异步 rm）→ 仍冻结在 16。只换 rm（保留异步 compress）→ 仍冻结在 16。说明异步 zlib 与异步 fs 在此场景的**组合**是触发条件，但两者单独裸测（33 连发）都完全正常。
4. `UV_THREADPOOL_SIZE=64` 只多推进 1 个 candidate 就冻结——不是简单的线程池饱和。
5. fsync 实测 5~14ms（/tmp 上 33 连发正常）；flock 原生插件 33 连发正常；裸 zstdCompress 33 连发正常。**所有单个环节裸测都不挂，挂需要 store 的完整上下文。**

## 已排除的假设

- ❌ 归档循环报错退出（reportArchive 零调用；循环体 catch 会继续跑）。
- ❌ seed store 干扰：测试里显式 `await f.seed.close()` 后仍冻结。
- ❌ CodeBuddy safe-delete/brokered fs shim 拦截 rm：`CODEBUDDY_SAFE_DELETE_ENABLED=0` 禁用后仍冻结。
- ❌ libuv 线程池耗尽：64 线程仍冻结。
- ❌ fsync 慢、flock 挂、zlib 单发挂：全部裸测正常。
- ❌ compaction 卡死：`compactStorage` 只有外部调用方，测试不调；探针确认 `compacting` 始终 undefined。
- ❌ `scheduleArchive` 外层 catch 静默吞错（report 零调用已排除）。

## 当前最强假设（未证实）

worker 事件循环被**同步 SQLite 调用**阻塞。`read()` 用 `BEGIN DEFERRED` 读事务；若两个 store 连接的写/读锁竞争发生在同一线程，配合 SQLite busy handler 的同步睡眠，可以造成「等锁→线程冻结→对方（同线程的另一连接）永远得不到调度→死锁」。矛盾点：`DatabaseSync(path, { timeout: 5000 })` 的 busy timeout 应该把等待限制在 5 秒——**除非 `timeout` 选项在 Node 24 的 node:sqlite 里语义不同/未生效，或 WAL 未真正开启**。注意：`PRAGMA journal_mode = WAL` 的**返回值从未被检查**（sqlite.ts ~417 行，busy 时静默保持 DELETE 模式不报错），这是一个真实的潜在缺陷，但「WAL 没开」未实测确认。

## 下一步（按性价比排序）

1. **还原 `tests/cold.spec.ts` 里残留的探针**：`git checkout -- packages/session/session-persistence-sqlite/tests/cold.spec.ts`（工作树里有一个 `PROBE journal_mode` console.error 未还原）。
2. **确认 journal_mode**：最直接的实测——把 vitest 的 thread-safe 池 `execArgv`（`vitest.shared.ts` 的 `vitestExecArgv`）临时加 `--report-on-signal --report-signal=SIGUSR2 --report-dir=/tmp/vh-report`（注意旗标拼写是 `--report-signal`，上次写错成 `--report-signal-signal` 导致 worker 起不来），冻结期间对 worker 进程发 SIGUSR2，报告文件里的 `javascriptStack` 就是阻塞线程的真实 JS 栈——一锤定音卡在哪个同步调用。
3. 若栈显示卡在 SQLite busy handler：查 node:sqlite 的 `timeout` 选项语义，并检查「同线程两个连接互等」是否成立（fixture seed store 不关 vs 归档 store 的写事务）。若是，**修测试**（fixture 的 seed 写完行后关闭）治标 + **修源码**（`PRAGMA journal_mode` 返回值必须校验，DELETE 模式下 loud fail）治本。
4. 若栈显示卡在 zlib 内部：Node 24 zstd 流与 sqlite 同线程互操作问题，给上游提 issue，本地先用同步 compress+rm 绕过（已验证可用，但产品代码要保留 fsync 语义，不能长期用同步版）。
5. 孤证参考：独立复现脚本 `scripts/stall-repro.ts`（未提交）目前停在 count=0（没造出候选），需要修到与 spec 行为一致后才能当 gdb 替代品；本机无 gdb/strace/py-spy，只有 cuda-gdb（不能用）。

## 复现命令

```sh
source ~/.nvm/nvm.sh && nvm use 24    # node 24.24
# PATH 里加 ~/envs/git/bin（git ≥2.36，本机已装）
./node_modules/.bin/vitest run --project thread-safe --testTimeout=30000 \
  packages/session/session-persistence-sqlite/tests/cold.spec.ts -t 'pages candidate batches'
```

每次都会冻结（count 停在 15~19）。整个文件其余 25 个用例全过，上游同代码 CI 绿。

## 结论对合并的影响

不阻塞合并收尾：这是「上游测试 + 本机环境」的深层互作用，代码与上游逐字节一致。已在
`upstream-v0.3.0-rc.1-merge.md` 记录为已知未解项。**不要**为了让它变绿而改产品语义
（fsync/异步 fs 是持久化契约）。
