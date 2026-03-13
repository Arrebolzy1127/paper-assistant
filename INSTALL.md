# Paper Assistant 安装和运行指南

## 🚀 快速开始

### 1. 安装依赖

```bash
cd paper-assistant
npm install
```

### 2. 运行应用

```bash
# 开发模式
npm start

# 或者
npm run start
```

### 3. 打包应用

```bash
# 打包 Windows 版本
npm run build:win

# 打包 macOS 版本
npm run build:mac

# 打包 Linux 版本
npm run build:linux

# 打包所有平台
npm run build
```

## 📁 文件说明

```
paper-assistant/
├── main.js              # Electron 主进程
├── preload.js           # 预加载脚本（安全桥接）
├── index.html           # 主界面
├── settings.html        # 设置界面
├── styles.css           # 样式表
├── app.js               # 渲染进程逻辑
├── package.json         # 项目配置
├── assets/              # 图标资源
│   ├── icon.png
│   ├── icon.ico
│   ├── icon.icns
│   └── tray-icon.png
└── README.md
```

## ⚙️ 功能特性

### ✅ 已实现

1. **🎨 现代毛玻璃 UI**
   - 渐变背景 + 浮动动画
   - 圆角卡片 + 流畅动效
   - 实时时钟显示

2. **🦾 OpenClaw 集成**
   - 一键启动 OpenClaw
   - 自动检测运行状态
   - 可配置的地址和命令

3. **🐕 唤醒大黄**
   - 点击按钮唤醒
   - 全局快捷键唤醒
   - 可爱动画效果

4. **📚 论文工具**
   - arXiv、Google Scholar
   - Papers With Code、Zotero
   - Semantic Scholar、Connected Papers
   - ResearchGate、Overleaf

5. **💬 聊天界面**
   - 内置对话功能
   - 快捷提示按钮
   - 打字动画效果

6. **⚙️ 系统功能**
   - 系统托盘图标
   - 最小化到托盘
   - 开机自启动
   - 全局快捷键
   - 设置面板

## ⌨️ 快捷键

| 功能 | 快捷键 |
|------|--------|
| 打开 OpenClaw | `Ctrl + O` |
| 唤醒大黄 | `Ctrl + Shift + D` (全局) |
| 关闭动画 | `ESC` |

## 🔧 配置说明

配置文件位置：
- Windows: `%APPDATA%/Paper Assistant/config.json`
- macOS: `~/Library/Application Support/Paper Assistant/config.json`
- Linux: `~/.config/Paper Assistant/config.json`

可配置项：
- `openclawUrl`: OpenClaw Web UI 地址
- `openclawCommand`: 启动 OpenClaw 的命令
- `globalShortcut`: 全局唤醒快捷键
- `autoStart`: 开机自启动
- `minimizeToTray`: 关闭时最小化到托盘

## 🐛 常见问题

### Q: 无法启动 OpenClaw
A: 请确保：
1. OpenClaw 已正确安装
2. `openclaw` 命令在系统 PATH 中
3. 在设置中检查 OpenClaw 地址是否正确

### Q: 全局快捷键不生效
A: 某些快捷键可能被系统或其他应用占用，尝试在设置中修改为其他组合。

### Q: 如何完全退出应用
A: 右键点击托盘图标，选择"退出"。

## 📄 许可证

MIT License

---

**让学术研究更高效！** 🎓🐕
