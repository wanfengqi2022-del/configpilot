# ConfigPilot

[简体中文](README.md)

ConfigPilot validates, converts, and compares JSON, YAML, and TOML in the browser. It requires no account or API. Configuration stays in page memory until you choose to copy or export a result.

![ConfigPilot running a configuration conversion](docs/screenshot.png)

## Install and run

Use Node.js 22.13 or later in the 22.x line, or Node.js 24 or later (24 LTS recommended), with npm. From the project directory:

```sh
npm ci
npm run dev
```

Open the local address printed by Vite. Paste configuration or import a UTF-8 file and check the selected format. JSON supports validation, formatting, minification, and conversion to YAML. YAML and TOML support validation and conversion to JSON. Copy or download the result.

Switch to Compare and select each side's format independently. Object key order is ignored and arrays are matched by index. The Markdown report shows up to 500 changes with JSON Pointer paths. Syntax errors include a line and column when the parser provides one.

Each input is limited to 256 KiB and outputs to 1 MiB. Conversion preserves the parsed data structure. Source comments and layout are discarded. TOML dates become strings. Values that cannot safely become JSON data are rejected.

## Development and feedback

ConfigPilot uses TypeScript, React, Vite, `jsonc-parser`, `yaml`, and `smol-toml`. Run `npm test` for tests or `npm run build` to generate `dist/` for a local static file server. Planned features include a collapsible diff tree and JSON Schema validation. File an issue for feedback, read the [contribution guide](CONTRIBUTING.md) before submitting a patch, and see the [security policy](SECURITY.md) for vulnerability reports.

Released under the [MIT License](LICENSE).
