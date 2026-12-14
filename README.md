# Pomotroid

轻量级中文番茄时钟 Web 应用，采用 **Vite + TypeScript + 原生 DOM/CSS + Vitest（jsdom）** 构建，零外部后端与音频文件依赖。

## 核心功能

- **标准番茄工作流**：默认 25 分钟专注 / 5 分钟短休 / 15 分钟长休，每自然完成 4 轮专注自动进入长休，长休结束后开启新一轮周期。
- **完整控制操作**：
  - **开始 / 暂停**：精确计时与冻结剩余秒数，基于 `Date.now()` 时间戳差值推进，避免后台标签页 `setInterval` 节流漂移。
  - **重置**：恢复当前阶段完整时长并置为空闲，保留今日已完成番茄数与当前周期轮次。
  - **跳过**：立即切换到下一阶段，不增加今日番茄计数、不累计连续专注轮次、不播放完成提示音。
- **自定义时长与严格校验**：支持设置专注、短休、长休时长（允许 `1 ~ 180` 分钟整数），拦截空值、小数、负数、越界及非数字输入，校验失败不覆盖已有配置。
- **提示音与静音开关**：使用浏览器原生 Web Audio API 合成温和的双音提示音，支持一键静音与 `aria-pressed` 无障碍状态同步，在不支持 `AudioContext` 的环境中自动静默降级。
- **本地持久化与跨日归零**：自动使用 `localStorage`（`pomotroid.config.v1`、`pomotroid.stats.v1`）持久化自定义时长、静音偏好与今日已完成番茄数，跨本地自然日自动归零，并容错损坏数据或存储异常。
- **标签页标题同步**：实时在浏览器标签页标题展示倒计时、当前阶段与 `[已暂停]` 状态。

## 目录结构

```text
├── index.html
├── src/
│   ├── main.ts                # 应用入口
│   ├── core/
│   │   ├── types.ts           # 核心类型与默认常量
│   │   ├── validation.ts      # 时长输入边界校验
│   │   ├── timer.ts           # 番茄钟状态机与时间格式化
│   │   ├── storage.ts         # localStorage 持久化与跨日归零
│   │   └── sound.ts           # Web Audio 提示音合成与安全降级
│   └── ui/
│       ├── app.ts             # 视图渲染、事件交互与时间戳驱动
│       └── styles.css         # 三阶段主题样式与响应式布局
└── tests/
    ├── unit/
    │   ├── validation.test.ts
    │   ├── timer.test.ts
    │   └── storage.test.ts
    └── integration/
        └── app.test.ts
```

## 本地运行与验证

```bash
# 安装依赖
npm install

# 启动本地开发服务
npm run dev

# TypeScript 类型检查
npm run typecheck

# 运行单元测试与集成测试
npm test

# 生产构建
npm run build

# 本地预览生产产物
npm run preview
```
