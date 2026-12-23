# Changelog
All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.3.0] - 2026-12-23
### Added
  - Rename (`F2`), find references (`Shift+F12`) and highlighting for every variable, not only `~environment` variables: `var` locals, arguments (`|a, b|`, `arg`, `...rest`), instance variables, `classvar` and `const` in class files, and interpreter variables (`a`–`z`). Each is resolved by scope, so a variable of the same name in a nested function or another region is left alone, and a rename that would make a use refer to a different variable is refused.
  - An **▶ Evaluate** CodeLens above each `( ... )` region in scripts (`.scd`). Setting: `supercollider.codeLens`.
  - Commands to show the level meters, oscilloscope, frequency analyzer and node tree, and to start and stop recording the server's output.
  - GitHub Actions CI: lint, unit and grammar tests, `nix flake check` and `nix build`.

### Fixed
  - Accented and other non-ASCII characters in sclang output no longer turn into `�` when they arrive split across two chunks.
  - sclang is detected as ready even when its "Welcome to SuperCollider" banner arrives in more than one chunk; before, evaluated code could stay queued forever.
  - *Run this SuperCollider file in Terminal* finds sclang in the default install location when `supercollider.sclangCmd` is not set, like interactive evaluation does, instead of showing an error.
  - `npm test` failed on Node 22 because `node --test` was given a directory, so the grammar tests never ran either.
  - The README's symlink example used the 0.1.0 directory name.

## [0.2.0] - 2026-12-18
### Added
  - Nix flake (`flake.nix`) that builds the extension from source with `buildNpmPackage`, so it can be installed on NixOS/Nix without the VS Code Marketplace or Open VSX. See the README's "NixOS / Nix" section.

## [0.1.0] - 2026-12-16
This is the first release of this fork of
[jatinchowdhury18/vscode-supercollider](https://github.com/jatinchowdhury18/vscode-supercollider),
published under the `guilibre` publisher.

### Added
  - Snippets: `synthdef`, `region`, `boot`, `pbind`, `pdef`, `ndef`, `routine`, `task`, `fork`, `if`, `do`, `collect`, `class`, `method`.
  - Outline (document symbols): classes, extensions, methods with arguments and fields in class files; `SynthDef`/`Ndef`/`Pdef`/`Tdef`/`Pdefn`/`Pbindef` definitions and top-level `~variables` in scripts.
  - Interactive evaluation: a long-running sclang process with a **SuperCollider Post** output channel. `Ctrl+Enter` evaluates the selection, the `( ... )` region around the cursor or the current line; `Shift+Enter` evaluates the line; the evaluated code flashes briefly.
  - `Ctrl+.` stops all sounds (`CmdPeriod.run`) and `Ctrl+B` boots the server.
  - Commands to start, stop and restart sclang, recompile the class library, reboot and quit the server, and show or clear the post window.
  - Status bar item showing whether sclang is running.
  - Autocomplete for class names, class methods and instance methods, argument hints (signature help) with keyword arguments, and hover for classes and methods. Built from the class library of the running sclang (quarks included) and cached for use without sclang.
  - Go to definition (`F12`) for classes and methods, opening the `.sc` file in the class library or quark that defines them.
  - Errors underlined in scripts while sclang runs: syntax errors, undefined classes and undefined variables, found by compiling (not running) each region and statement; statements continued on the next line are checked as one. Setting: `supercollider.diagnostics`.
  - Autocomplete and argument hints infer simple variable types: literals, `[...]`, `{...}`, `Foo(...)`, `Foo.new`/`.ar`/`.kr`, and variables last assigned one of those.
  - Find references (`Shift+F12`), rename (`F2`) and highlighting for `~environment` variables, across open files and the workspace's `.scd`/`.sc` files.
  - Server status in the status bar: average CPU and synth count, with peak CPU, UGens, groups and SynthDefs on hover; click to boot or quit. Setting: `supercollider.serverStatus`.
  - `Ctrl+D` opens help for the word under the cursor on docs.supercollider.online, or in the HelpBrowser with `supercollider.help.source`.
  - sclang is found automatically in the default install location when `supercollider.sclangCmd` is not set.
  - Document and range formatter: re-indents from bracket depth (a lone top-level `(` region adds no indentation), removes trailing whitespace and normalizes spacing around commas, keyword arguments and binary operators. Turn spacing off with `supercollider.format.spacing`.
  - Highlighting for chars (`$a`), radix/hex numbers, scale degrees (`4s`, `3bb`), `pi` multiples, nested block comments, method calls, operators and adverbs (`+.x`), `super`, `currentEnvironment`, primitives (`_Foo`), `arg` declarations, class extensions (`+ String {`), class methods (`*new`) and accessors (`<>`).
  - Grammar tests (`vscode-tmgrammar-test`) and formatter tests (`node --test`); run both with `npm test`.

### Changed
  - Renamed to **SuperCollider Tools** (`guilibre.supercollider-tools`) for Marketplace publishing.
  - Rewritten in TypeScript, compiled to `out/`.
  - Grammar rewritten with standard TextMate scope names, so themes color it correctly.
  - Class names are highlighted when adjacent to other classes (`Pbind(Pseq(...))`).
  - `.schelp` files are no longer treated as SuperCollider code.
  - Language configuration: no auto-closed quotes inside strings and comments, `~vars` and `\symbols` count as one word, indentation rules and folding for `( ... )` regions.
  - Requires VS Code 1.100.0 or newer.
  - `lineComment` in `language-configuration.json` uses the object form expected by current VS Code.
  - Replaced the deprecated `vscode` package with `@types/vscode`.
  - Migrated ESLint to version 10 and to the flat config format (`eslint.config.js`).
  - Updated repository, homepage and publisher metadata to point to the fork.

### Fixed
  - Running a file whose path contains spaces.
  - Running without `supercollider.sclangCmd` set now shows an error with a link to the setting instead of sending `null file.scd` to the terminal.
  - Error on deactivation when no terminal had been created.

### Removed
  - Unused dependencies: `tar`, `typescript`, `@types/mocha`, `@types/node`.
  - Unused `path` import in `extension.js`.

### Security
  - Removed all dependencies with known vulnerabilities from the previous dependency tree.

## [0.0.2] - 2019-05-19
### Changed
  - The `supercollider.scPath` setting has been replaced with the new `supercollider.sclangCmd`.
    For more information, see the latest [Instructions](https://github.com/jatinchowdhury18/vscode-supercollider#instructions).

### Security
  - Updated ``tar`` dependency to version 4.4.2 or greater.

## [0.0.1] - 2019-03-17
### Initial Release
