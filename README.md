# 域名下载分流 (Domain Download Router)

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-blue.svg)](manifest.json)
[![Version](https://img.shields.io/badge/version-1.2.1-informational.svg)](manifest.json)

Chrome / Edge 扩展：按**发起下载的页面域名**（含 `localhost` / IP）把文件分到不同子文件夹，避免全部堆在「下载」目录。优先用页面 `referrer` / 当前标签页，而不是 CDN 的 `finalUrl`（例如在 `o2o.jd.com` 下载不会落到 `storage.jd.com`）。

> **Chrome / Edge extension** that routes downloads by the **page that started the download** (including `localhost` and LAN IPs), not the CDN host of the file bytes.

**平台**：Windows / macOS / Linux（Chrome、Edge 均可加载）。路径为浏览器「下载」目录下的相对子文件夹，与系统无关。

## 功能 Features

- 按**页面域名**自动分流到 `下载目录/文件夹名/`（优先 referrer / 当前标签，避免 CDN 域名干扰）
- **多域名共用文件夹**：换行填写多个域名，或批量合并到同一目录
- **批量处理**：全选 / 多选后批量改文件夹、合并、删除
- **优化操作**：按 matchKey 去重、规范化非法文件夹名（含 Windows 非法字符）
- **本地调试特殊处理**：`localhost:3100`、`127.0.0.1:8080`、内网 IP 等按 **主机+端口** 区分
- 首次遇到新地址时，自动读取页面标题生成文件夹名
- 未手动改名的本地规则会跟随页面标题更新；手动改名后锁定

> 受 Chrome 安全限制，路径只能是「下载」目录下的相对子路径，不能指定任意绝对路径。

## 安装 Install

### 开发者模式（推荐）

1. 克隆仓库：

```bash
git clone https://github.com/shirenran/domain-download-router.git
cd domain-download-router
```

2. 打开 Chrome → `chrome://extensions`（Edge → `edge://extensions`）
3. 开启右上角「开发者模式」
4. 「加载已解压的扩展程序」→ 选择本仓库目录
5. 点击扩展图标打开设置页

## 推荐用法

1. 打开本地项目页面（如 `http://localhost:3100`）
2. 在设置页点「扫描当前标签页」，或直接下载一次文件自动建规则
3. 把文件夹名改成你习惯的项目名（改完后标记为「已手动命名」，不再被标题覆盖）
4. 需要多个域名进同一目录时：点「多域名同文件夹」，或勾选规则后「合并到同一文件夹」

## 目录结构

```
manifest.json
background.js          # 下载拦截与分流
lib/host.js            # 域名/本地判断、标题清洗
lib/storage.js         # 规则存储与批量操作
options/               # 设置页
icons/
```

## 权限说明

| 权限 | 用途 |
| --- | --- |
| `downloads` | 拦截下载并指定相对保存路径 |
| `storage` | 保存分流规则 |
| `tabs` / `<all_urls>` | 读取页面标题与匹配标签页以生成文件夹名 |

规则仅保存在本机浏览器扩展存储中，不会上传到任何服务器。

## 贡献 Contributing

Issue 与 Pull Request 都欢迎。改动前请先说明使用场景；保持 Manifest V3，并尽量复用现有 `lib/` 逻辑。

## 友情链接

- [LINUX DO](https://linux.do)

## License

[MIT](LICENSE) © shirenran
