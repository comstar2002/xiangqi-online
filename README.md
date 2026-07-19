# 双人对弈（象棋 + 五子棋）

极简双人联网棋类游戏：Node.js + WebSocket 房间对战，单页客户端，仅一个依赖（`ws`）。
打开页面 → 选择象棋或五子棋 → 创建房间 → 把邀请链接发给朋友即可对弈。

## 本地运行

```bash
npm install
npm run dev          # 默认 http://localhost:7100
npm run dev -- --port 8080   # 指定端口
```

打开页面 → 创建房间 → 把邀请链接发给朋友即可对弈。

## 测试

```bash
node test-e2e.js     # 规则 + 双人对弈端到端测试
```

## 部署到 Render（免费、固定网址）

1. 把本仓库推送到 GitHub
2. 打开 [render.com](https://render.com)，用 GitHub 登录
3. **New → Web Service** → 选择本仓库（`render.yaml` 已写好全部配置，无需手填）
4. 点 **Create Web Service**，约 2 分钟后得到固定网址 `https://<你的名字>.onrender.com`

> 免费套餐 15 分钟无人访问会休眠，再次打开首个页面需等待约 1 分钟唤醒，之后正常。
