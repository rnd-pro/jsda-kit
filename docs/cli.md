# CLI Reference

## Usage

```bash
jsda <command> [options]
```

Option values can follow a space or `=`: `--port 8080` and `--port=8080` are the same. Unknown commands and options, missing values, and options that a command does not support stop the CLI with an error.

## Exit Codes

Commands exit with code 1 when they fail, and errors are printed to stderr. A build processes every entry it can, then fails with a list of the sources that did not build: entries that cannot be imported or have no text output, bundles with errors, components that cannot be loaded or rendered for SSR, and output path conflicts.

Each failure shows the file, line, and source code when the location is known. Errors with the same cause are reported once, with the list of affected entries.

A missing `static.sourceDir` is an error too, unless the project only copies files with `static.copy`.

An error in `project.cfg.js` stops `serve`, `build`, and `ssg`. The defaults are used only when the file does not exist.

## Output

A build lists its files by type and size. Above 30 files it shows totals per type and the largest files; use `--verbose` for the full list. `ssg` reports each rebuild in one line. `serve` logs the status, URL, time, and how each response was made: `rendered`, `built`, `bundled`, `file`, `cached`, `answered`, `missing`, `rejected`, or `failed`.

Colors, bars, and the progress line appear only in terminals that support them. Pipes and CI logs get plain text. `NO_COLOR` turns styles off, `FORCE_COLOR` turns colors on.

## Commands

### `serve`

Start the development server.

```bash
jsda serve
jsda serve --port=8080
```

| Option | Description |
|--------|-------------|
| `--port <number>` | Server port (default: from config or 3000) |

### `build`

Build static assets for production. PDF entries are skipped.

```bash
jsda build
jsda build --output=./public
```

| Option | Description |
|--------|-------------|
| `--output <dir>` | Output directory (default: from config or ./dist) |
| `--verbose` | List every file of a build with more than 30 files, and every copied file |

### `build-pdf`

Build static assets and PDF entries for production.

```bash
jsda build-pdf
jsda build-pdf --output=./public
```

PDF rendering requires `puppeteer` installed in the project.

| Option | Description |
|--------|-------------|
| `--output <dir>` | Output directory for regular static outputs. PDFs use `static.pdf.outputDir` when configured. |

### `ssg`

Start SSG watcher for development. Watches `sourceDir` for changes, rebuilds automatically, and serves a [preview](./ssg.md#preview) that reloads open pages. PDF entries are skipped.

```bash
jsda ssg
jsda ssg --output=./public
```

### `ssg-pdf`

Start SSG watcher with PDF generation enabled.

```bash
jsda ssg-pdf
jsda ssg-pdf --output=./public
```

### `scaffold`

Scaffold a new JSDA project with a complete runnable structure.

```bash
npx jsda-kit scaffold
```

The folder has to be empty, so use `npx jsda-kit`, which needs no installation.

Creates project structure by fetching the official [JSDA Template](https://github.com/rnd-pro/jsda-template).

See the [Live Demo](https://rnd-pro.github.io/jsda-template/) or read the [Scaffolding Guide](./scaffolding.md) for more details on the included structure.

## Global Options

| Option | Description |
|--------|-------------|
| `-h`, `--help` | Show help message |
| `-v`, `--version` | Show version number |
