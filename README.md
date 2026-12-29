# Agent Metric — Magpie 模型稳定性大盘

基于本机 Magpie 网关使用日志（`~/.config/magpie/usage.jsonl`）构建的模型稳定性可观测性大盘，按不同模型视角实时展示**最终成功率、首试成功率、重试成功率、最终失败率**、时间趋势、重试次数分布、失败原因归因与近期异常链路明细。

## 快速开始

```bash
npm install
npm run dev
```

- 前端大盘地址：`http://localhost:5680`
- 后端聚合接口：`http://localhost:3002/api/magpie/stability`

### 可选环境变量

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `MAGPIE_USAGE_PATH` | `~/.config/magpie/usage.jsonl` | 指定自定义 Magpie `usage.jsonl` 日志路径 |
| `PORT` | `3002` | 后端 Express API 监听端口 |
| `HOST` | `127.0.0.1` | 后端 Express API 监听地址 |

## 指标口径说明

- **逻辑请求还原**：按网关 `route_id` 将同一次逻辑请求的多次上游尝试（`handed_on` / `tries`）归组，过滤 `probe`、`search` 与空模型记录。
- **隐性流式失败识别**：准确识别 `status === 200` 但 `err` 非空的流式报错，不只看 HTTP 状态码。
- **499 取消与 Reported 上报隔离**：默认排除客户端主动取消（`499 / agent_canceled`）与仅含成功记录的 `reported` 上报数据，页面顶部提供一键开关切换口径。
- **重试成功率**：`重试后最终成功数 / 触发重试的有效逻辑请求数`（无重试时显示 `—`）。
