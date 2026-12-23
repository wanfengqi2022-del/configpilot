# ConfigPilot

![OSS Club · Winter ’27](./oss-club-light.svg)

[English](README_EN.md)

ConfigPilot 在浏览器内校验、转换和比较 JSON、YAML、TOML 配置。无需账号或 API。配置内容仅在当前页面内存中处理，文件导出由你触发。

![ConfigPilot 实测界面](docs/screenshot.png)

## 安装与使用

使用 Node.js 22.13 或更新的 22.x，或 Node.js 24+（推荐 24 LTS），以及 npm。在项目目录运行：

```sh
npm ci
npm run dev
```

打开 Vite 显示的本地地址。粘贴配置或导入 UTF-8 文件，选择格式。JSON 支持校验、格式化、压缩和转 YAML。YAML 和 TOML 支持校验和转 JSON。处理后可复制或下载结果。

在「差异比较」中，分别为 A、B 选择格式再运行比较。对象的键顺序不影响结果，数组按索引对齐。差异用 JSON Pointer 标出路径，显示前 500 处变更，可导出 Markdown。语法解析器提供位置时，界面显示行列。

每份输入上限 256 KiB，结果上限 1 MiB。转换保留解析出的数据结构，注释和原始排版不会进入输出。TOML 日期转为字符串，无法用 JSON 安全表示的值会报错。

## 开发与反馈

使用 TypeScript、React、Vite、`jsonc-parser`、`yaml` 和 `smol-toml`。运行 `npm test` 或 `npm run build`，构建产物位于 `dist/`，可通过本地静态文件服务运行。计划增加可折叠差异树和 JSON Schema 校验。欢迎在 Issues 反馈，贡献请参阅[贡献指南](CONTRIBUTING.md)，安全问题请参阅[安全政策](SECURITY.md)。

采用 [MIT 许可证](LICENSE)。
