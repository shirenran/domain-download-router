# 域名下载分流 (Domain Download Router)

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-blue.svg)](manifest.json)

Chrome 扩展：按当前域名（含 `localhost` / IP）把下载文件分到不同子文件夹，避免全部堆在「下载」目录。

> **Chrome extension** that routes downloads into per-domain folders (including `localhost` and LAN IPs), so files are no longer dumped into a single Downloads pile.

## 功能 Features

- 按域名自动分流到 `下载目录/文件夹名/`
- **本地调试特殊处理**：`localhost:3100`、`127.0.0.1:8080`、内网 IP 等按 **主机+端口** 区分（同一端口不同时期可对应不同项目）
- 首次遇到新地址时，自动读取页面标题生成文件夹名
- 设置页可随时编辑、删除规则；本地规则支持「读取标题」一键刷新
- 未手动改名的本地规则，会在后续下载时跟随页面标题更新建议名；手动改名后锁定

> 受 Chrome 安全限制，路径只能是「下载」目录下的相对子路径，不能指定任意绝对路径。

## 安装 Install

### 开发者模式（推荐）

1. 克隆仓库：

```bash
git clone https://github.com/shirenran/domain-download-router.git
cd domain-download-router
```

2. 打开 Chrome → `chrome://extensions`
3. 开启右上角「开发者模式」
4. 「加载已解压的扩展程序」→ 选择本仓库目录
5. 点击扩展图标打开设置页

## 推荐用法

1. 打开本地项目页面（如 `http://localhost:3100`）
2. 在设置页点「扫描当前标签页」，或直接下载一次文件自动建规则
3. 把文件夹名改成你习惯的项目名（改完后标记为「已手动命名」，不再被标题覆盖）

## 目录结构

```
manifest.json
background.js          # 下载拦截与分流
lib/host.js            # 域名/本地判断、标题清洗
lib/storage.js         # 规则存储
options/               # 设置页
icons/
scripts/gen_icons.py
```

## 重新生成图标

```bash
python3 scripts/gen_icons.py
```

需要已安装 Pillow：`pip install pillow`

## 权限说明

| 权限 | 用途 |
| --- | --- |
| `downloads` | 拦截下载并指定相对保存路径 |
| `storage` | 保存分流规则 |
| `tabs` / `<all_urls>` | 读取页面标题与匹配标签页以生成文件夹名 |

规则仅保存在本机 Chrome 扩展存储中，不会上传到任何服务器。

## 贡献 Contributing

Issue 与 Pull Request 都欢迎。改动前请先说明使用场景；保持 Manifest V3，并尽量复用现有 `lib/` 逻辑。

## License

[MIT](LICENSE) © shirenran
