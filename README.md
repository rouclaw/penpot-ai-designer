# Penpot AI Designer（插件）

## 本地开发

1. 安装依赖

```bash
npm i
```

2. 启动开发服务（构建 watch + 本地静态服务）

```bash
npm run dev
```

3. 在 Penpot 桌面版加载（未打包 / 本地调试）

- 打开任意文件，打开插件管理器（`⌘ + ⌥ + P`）
- 添加插件 Manifest URL：`http://localhost:4400/manifest.json`
- 安装后打开插件即可

## 生产构建

```bash
npm run build
```

- 构建输出：`dist/`
- 部署时需要同时提供 `manifest.json` 与 `dist/`（例如将整个目录发布为静态站点）

## src 目录结构（重构后）

- `src/services/`：AI 调用与流式解析（OpenAI/Ollama）
- `src/renderer/`：PenpotRenderer 渲染引擎（AI JSON → Penpot Shape）
- `src/stores/`：designConfig 全局配置与样式覆盖
- `src/agents-config/`：agents 配置默认值与校验（baseURL/apiKey/model）
- `src/ui/`：插件 UI 逻辑（入口仍由根目录 `ui.ts` 引用）
- `src/index.ts`：统一出口（导出公共 API）

## AI 配置面板

- 默认折叠：仅显示“展开 AI 配置”按钮
- 展开/收起：CSS transition（300ms），折叠时 `display:none`，表单状态不会丢失
- 保存配置：先校验再保存（OpenAI 模型要求 apiKey；Ollama 模型允许 apiKey 为空）

## 交互体验优化

### 1) 实时进度条（Status Bar）

- UI 顶部新增 Status Bar：24px 高度，背景 `#F3F4F6`，文字 `#111827`，字号 12px；右侧 8px 圆角进度条，300ms `ease-out` 动画
- main 侧创建元素时发送消息：
  - `{ type: 'progress', payload: '正在创建： xxx ' }`
  - `{ type: 'progress-done' }`
  - `{ type: 'progress-error', payload: '错误信息' }`
- UI 侧监听 `message` 事件，实时更新文案与进度条；done 后 1.5s 自动淡出隐藏；error 红底红字常驻，支持手动关闭

![statusbar](assets/interaction-statusbar/statusbar.gif)

### 2) 自动对焦（centerOn + 500ms 防抖）

- 生成流程末尾获取本次新建 Board id（`newBoardId`），调用 `penpot.viewport.centerOn(newBoardId)` 并 `await`（若返回 Promise）
- 500ms 内连续生成多个 Board 时，仅最后一次 centerOn 生效，避免视口抖动

E2E（Penpot 沙盒）：在 Penpot 仓库自带的 plugins e2e 工程中提供可复现用例，断言视口中心与 Board 中心误差 < 2px：

```bash
cd /Users/apple/codespace/penpot/penpot/plugins/apps/e2e
pnpm test
```

### 3) 二次修改能力（修改选中 + 回滚）

- UI：聊天输入框下方新增“修改选中”按钮（仅单选时启用）与“撤销”按钮
- main：读取 `penpot.selection`（必须单选）→ 组装 `{ id, type, name, attributes }` → `POST /api/update-element` 获取 patch → `penpot.updateElement(id, patch)`（不存在则 `queryElement` 后逐属性赋值）
- 失败：8s 超时或非 2xx 时 UI 提示“修改失败，请重试”，并 `console.error` 记录细节；支持一键回滚 `penpot.history.undo()`

![update-selected](assets/interaction-statusbar/update-selected.gif)

## 测试与覆盖率

```bash
npm test
npm run test:coverage
```

- 覆盖率（本仓库当前配置口径）：Statements 91%+、Lines 94%+、Functions 98%+

## 质量检查

```bash
npm run typecheck
npm run type-coverage
npm run lint
npm test
```
