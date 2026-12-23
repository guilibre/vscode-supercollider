# SuperCollider Extension for VS Code

[![license](https://img.shields.io/badge/license-MIT-brightgreen.svg)](https://raw.githubusercontent.com/guilibre/vscode-supercollider/master/LICENSE.md)

> **Note:** this is a fork of
> [jatinchowdhury18/vscode-supercollider](https://github.com/jatinchowdhury18/vscode-supercollider),
> updated for current
> versions of VS Code. All credit for the original work goes to Jatin Chowdhury.

SuperCollider Tools is a [SuperCollider](https://supercollider.github.io/)
extension for [Visual Studio Code](https://code.visualstudio.com/).
You must have SuperCollider installed.

## Features
 - Syntax highlighting
 - Interactive evaluation with a post window, like the SuperCollider IDE, and
   an **▶ Evaluate** button above each `( ... )` region
 - Commands for recording and for the meter, scope and node tree windows
 - Code formatter (*Format Document* / *Format Selection*)
 - Autocomplete, argument hints and hover for classes and methods
 - Go to definition (`F12`) of classes and methods, in the class library and quarks
 - Errors underlined as you type: syntax errors, undefined classes and variables
 - Find references, rename and highlight variables: `~environment` variables
   across the workspace, locals, arguments and class variables by scope
 - Server status (CPU, synths) in the status bar
 - Help for the word under the cursor
 - Snippets for common SuperCollider code
 - Outline of classes, methods, SynthDefs and `~variables`
 - Running a whole file in the VS Code terminal

## Getting started
1. Install SuperCollider from the [SuperCollider website](https://supercollider.github.io/).
2. Install the SuperCollider Tools extension (`guilibre.supercollider-tools`).
3. Open a `.scd` file and press `Ctrl+Enter` on some code. sclang starts
   automatically and its output appears in the **SuperCollider Post** panel.

The extension looks for sclang in the default install location
(`C:\Program Files\SuperCollider-*` on Windows,
`/Applications/SuperCollider.app` on macOS), then on `PATH`. If yours is
elsewhere, set its full path:

```json
"supercollider.sclangCmd": "C:\\Program Files\\SuperCollider-3.14.1\\sclang.exe"
```

## NixOS / Nix

This repo is a Nix flake that builds the extension straight from source (tsc
compile), so no Marketplace or Open VSX account is needed. Try it locally:

```sh
nix build github:guilibre/vscode-supercollider
```

This produces `result/share/vscode/extensions/guilibre.supercollider-tools`.
To install it, with home-manager:

```nix
{
  inputs.vscode-supercollider.url = "github:guilibre/vscode-supercollider";

  # inside your home-manager config, using the input above:
  programs.vscode.profiles.default.extensions = [
    inputs.vscode-supercollider.packages.${pkgs.system}.default
  ];
}
```

Without home-manager, symlink the built extension into VS Code's extensions
directory:

```sh
ln -s "$(nix build github:guilibre/vscode-supercollider --print-out-paths)/share/vscode/extensions/guilibre.supercollider-tools" \
  ~/.vscode/extensions/guilibre.supercollider-tools-0.3.0
```

`nix develop` opens a shell with Node.js for working on the extension itself.

## Keyboard shortcuts
| Shortcut       | Command                                                                                |
| -------------- | -------------------------------------------------------------------------------------- |
| `Ctrl+Enter`   | Evaluate the selection, or the `( ... )` region around the cursor, or the current line |
| `Shift+Enter`  | Evaluate the current line                                                              |
| `Ctrl+.`       | Stop all sounds (`CmdPeriod.run`)                                                      |
| `Ctrl+B`       | Boot the server                                                                        |
| `Ctrl+D`       | Open help for the class or method under the cursor                                     |
| `Ctrl+Shift+B` | Run the whole file with sclang in the terminal                                         |

On macOS use `Cmd` instead of `Ctrl`. The shortcuts only apply in
SuperCollider files. A region is a block whose opening `(` is the first
thing on its line, as in the SuperCollider IDE. In scripts (`.scd`), an
**▶ Evaluate** button above each region evaluates it with a click; turn it
off with `"supercollider.codeLens": false`.

Other commands, in the Command Palette under **SuperCollider**: start, stop
and restart sclang, recompile the class library, reboot and quit the server,
show and clear the post window, start and stop recording the server's output
(`s.record`), and open the level meters, oscilloscope, frequency analyzer and
node tree windows (these windows need sclang's Qt GUI).

## Autocomplete

While sclang runs, the extension reads your class library from it, including
installed quarks, and caches it, so this keeps working after sclang stops:

- **Completion**: class names, class methods after `SinOsc.`, and instance
  methods after `x.`. The type of `x` is inferred when it is simple: literals,
  `[...]` (Array), `{...}` (Function), `Foo(...)`, `Foo.new(...)`,
  `SinOsc.ar(...)`, and variables or `~variables` last assigned one of those
  (`var sig = SinOsc.ar; sig.` lists `SinOsc` methods). Otherwise all methods
  are listed.
- **Argument hints**: typing `SinOsc.ar(` shows
  `freq: 440.0, phase: 0.0, mul: 1.0, add: 0.0` and highlights the current
  argument, also for keyword arguments (`mul: `) and `Pbind(` (`Pbind.new`).
- **Hover**: a class shows its superclasses and class methods, with a link to
  its help page; a method shows its arguments.

- **Go to definition** (`F12`, `Ctrl+Click`): opens the `.sc` file where a
  class or method is defined, in the class library or a quark. For a method
  whose receiver type is unknown, it lists every class that defines it.

The library is read again after every *Recompile Class Library*, so new
classes show up after a recompile.

## Errors

While sclang runs, scripts (`.scd`) are checked as you type: sclang compiles
the code without running it, and syntax errors, undefined classes and
undefined variables are underlined and listed in the Problems panel. Each
`( ... )` region and each statement outside regions is checked on its own, the
way you evaluate them; a statement that continues on the next line (a line
ending with an operator, comma or dot, or the next line starting with
`.method`) is checked as one. Class files (`.sc`) are not checked. Turn it off with
`"supercollider.diagnostics": false`.

## Variables

On any variable, **Rename** (`F2`), **Find all references** (`Shift+F12`) and
highlighting of its other uses work, with assignments (`x = ...`) highlighted
differently from reads. Uses inside strings, symbols and comments, method
names (`x.freq`, `freq(1)`) and keyword arguments (`freq: 440`) are ignored.

**`~environment` variables** are found in open SuperCollider files and in the
workspace's `.scd` and `.sc` files, and renamed everywhere (type the new name
with or without `~`).

**Other variables** are renamed in their own file, following their scope:

- `var` locals and arguments (`|freq, amp|`, `arg freq;`, `...rest`), in
  functions, methods and `( ... )` regions. A variable with the same name in a
  nested function is a different variable, and each region or loose statement
  of a script is evaluated on its own, so its `var`s are separate too.
- In class files, instance variables (`var <>freq`), `classvar` and `const`.
  Renaming an instance variable with `<` or `>` also renames its getter or
  setter, so code that calls them (`x.freq`) needs updating by hand, as do
  subclasses and class extensions in other files.
- Interpreter variables: single letters `a` to `z` used without a declaration
  in scripts. They are shared by the whole file, and their new name must also
  be a single letter.

The rename is refused when the new name is already used in the same scope,
or when it would change what another use refers to (hiding an outer variable
or being hidden by an inner one). Variables declared in a superclass, in
another file, can't be renamed.

## Status bar

- **sclang**: whether sclang is stopped, starting or ready. Click to start or
  stop it.
- **Server** (while sclang runs): `off`, or the average CPU and the number of
  synths. Hover for peak CPU, UGens, groups and SynthDefs; click to boot or
  quit the server. Turn it off with `"supercollider.serverStatus": false`.

## Help

`Ctrl+D` opens the help for the word under the cursor (or the selection): a
class opens its page on [docs.supercollider.online](https://docs.supercollider.online),
anything else opens a search there. To use the SuperCollider HelpBrowser
instead, set `"supercollider.help.source": "helpBrowser"`.

## Formatter
The formatter fixes indentation from bracket depth (a lone top-level `(`
adds no indentation), removes trailing whitespace and normalizes spaces
around commas, keyword arguments and binary operators. It never adds or
removes lines. To keep your own spacing and only fix indentation, set
`"supercollider.format.spacing": false`.

## Snippets
Type a prefix and pick it from the suggestions:

| Prefix                    | Inserts                                              |
| ------------------------- | ---------------------------------------------------- |
| `synthdef`                | `SynthDef` with `out`, `freq`, `amp` and an envelope |
| `region`                  | an evaluation region `( ... )`                       |
| `boot`                    | `s.waitForBoot { ... }`                              |
| `pbind`, `pdef`           | a `Pbind` / a `Pdef` wrapping a `Pbind`              |
| `ndef`                    | an `Ndef` with a function                            |
| `routine`, `task`, `fork` | a `Routine`, a `Task`, a `fork` with a `loop`        |
| `if`, `do`, `collect`     | control flow and iteration                           |
| `class`, `method`         | class and method definitions for `.sc` files         |

## Outline
The Outline panel, breadcrumbs and *Go to Symbol in Editor* (`Ctrl+Shift+O`)
list:
- in class files: classes, class extensions (`+ String`), methods with their
  arguments, and `var` / `classvar` / `const` fields;
- in scripts: `SynthDef`, `Ndef`, `Pdef`, `Tdef`, `Pdefn` and `Pbindef`
  definitions by name, and `~variables` assigned outside functions.

## Development

The extension is written in TypeScript (`src/`), compiled to `out/`.

```sh
npm install
npm run compile   # or: npm run watch
npm test          # compiles, then runs unit and grammar tests
npm run lint
```

Press `F5` in VS Code to open a window with the extension loaded (it starts
`npm run watch` first).

## License
SuperCollider Tools is licensed under the
[MIT License](https://opensource.org/licenses/MIT).
Original work copyright (c) 2019 Jatin Chowdhury;
fork changes copyright (c) 2026 Guilherme Librelon.
