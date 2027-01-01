# Heme Python

A single-file language server for Python source, written in [Blood](https://github.com/anomalyco/blood)
with [Heme](https://github.com/Ameyanagi/heme-lsp). It runs over stdio and
does its own lexical analysis. It never starts Python, imports a module, reads
a workspace file or evaluates code. The editor supplies the open document.

## Try it in VS Code

To build the local Linux x64 extension, use an x86-64 Linux host with glibc,
Git, Blood **0.0.30**, Clang 16 or later, Node.js 22 or later and npm. The
build downloads the locked dependencies. Run these commands at the repo root.

```sh
scripts/package.sh
code --install-extension "$PWD/dist/heme-python-linux-x64.vsix"
```

The VSIX includes the native server, so the machine running it only needs
a compatible Linux x64 VS Code extension host (VS Code 1.91 or later).
Reload the window after replacing an installed copy.

Press **Ctrl+Shift+P** and choose **Heme Python: Open Example**
(**Heme Python: サンプルを開く**). The command opens [the bundled sample](examples/greeter.py)
in a fresh, unsaved Python tab, even with no Python file open. It writes
nothing to the workspace. The cursor starts on `greet` after the rocket.
**F12** jumps to the name on the `def` line, and **Shift+F12** finds
the call inside `welcome` too. Hover shows the signature and the first
nonblank docstring line. Expand `Greeter` in Outline to find `welcome`.
Try replacing the call name with `gre` and pressing **Ctrl+Space**.
After accepting a completion, leave the caret just before `(` and press
**F12**. Navigation works at the end of a name as well as inside it.

```python
class Greeter:
    """Build a greeting."""

    def welcome(self, name: str) -> str:
        """Say hello to one person."""
        return greet(name)


def greet(name: str) -> str:
    """Return a friendly message."""
    return f"Hello, {name}!"


message = "🚀"; greet("Ada")
# A comment mentioning greet("Ada") is not a call.
```

Append `]` after the call to see an error on that character. Press **Ctrl+Z**
to undo the edit and clear the diagnostic. No save is needed.

### Working alongside Pylance

Heme Python uses VS Code's existing Python language mode. It starts by
default for Python files and untitled Python tabs, including in Restricted
Mode. Pylance and other providers may offer overlapping results. Heme does
not inspect installed extensions or change their settings.

To leave another provider in charge, open **Language Status** in a Python
tab and select **Manage Heme Python Analysis**, or search User Settings for
`heme-python.enabled`. Turn it off to stop the server and clear Heme's
diagnostics and navigation. The example command stays available. Turn it
back on to analyze open tabs, including unsaved edits, without a reload.

The [machine-scoped setting](https://code.visualstudio.com/api/references/contribution-points#contributes.configuration)
belongs in User Settings. Workspace settings cannot enable the server or
select an executable. The extension runs only its bundled
`bin/linux-x64/heme-python-lsp`. If Language Status reports a failed start
or an unexpected stop, check **Heme Python** in the Output panel, then
switch analysis off and on to retry. To uninstall, run
`code --uninstall-extension heme-local.heme-python`.

## Use another editor

```sh
scripts/build.sh
```

Configure your editor's Python LSP client to start the resulting
`$PWD/heme-python-lsp` with no arguments over stdio. The standalone build
only needs Blood, Clang and Git. The executable reserves stdout for LSP.
Send the exact language ID `python` in `textDocument/didOpen`. Heme accepts
untitled Python drafts and ignores other language IDs even for `.py` paths.

## Coverage

- **Navigation** indexes `def`, `async def` and `class`, including multiline
  headers, nested declarations and methods. Definitions select only the name.
  Hover includes a bounded signature and, when available, a short plain
  docstring summary. Previews fold line breaks and escape control characters
  without changing the underlying source ranges. References honor the
  client's include-declaration flag.
- **Scope** distinguishes same-named methods in different classes and nested
  functions. Methods can be found through a known class name or a conventional
  first `self` or `cls` parameter. Local bindings include parameters, imports,
  assignments, unpacked targets and loop variables. Expressions in defaults
  and annotations can still refer to outer names. Lambdas and comprehensions
  have their own local bindings, including in one-line suites.
- **Type parameters** in generic classes, functions and `type` aliases hide
  same-named outer declarations. In `def choose[T](item: T = T()):` the
  annotation uses the type parameter, while `T()` can still refer to an
  outer class. See Python's [annotation scopes](https://docs.python.org/3/reference/executionmodel.html#annotation-scopes).
  Type variables and aliases do not get their own navigation targets.
- **Pattern matching** treats bare captures in `case` clauses as local
  bindings. Constructor names, dotted paths and expressions in guards stay
  available for navigation. An annotation such as `match[0]: Item = Item()`
  keeps both references to `Item`.
- **Properties** group a class's `@property` with matching `@name.getter`,
  `@name.setter` and `@name.deleter` methods. For example, `self.value = 1`
  jumps to the setter and `return self.value` jumps to the getter. Find All
  References covers the whole group. Outline keeps the individual accessors.
- **Overloads** recognize consecutive `@overload`, `@typing.overload` and
  `@typing_extensions.overload` definitions. Calls jump to the implementation
  when present, otherwise to the stubs. Hover previews additional signatures.
  Other repeated bindings in the same scope make uses ambiguous, so each
  declaration remains visible but the server declines to guess a target.
- **Completion** suggests visible declarations for a case-sensitive prefix
  and class members after a recognized dot. The edit replaces the entire
  identifier, even with the cursor in its middle. A dot followed by whitespace
  offers an insertion that leaves the following code intact. Bases, annotations
  and defaults can be completed before a header is finished. Lists stop at
  100 matches and signal when more typing would narrow the results.
- **Structural errors** flag unclosed, mismatched or unexpected brackets,
  unterminated strings, missing parameter lists such as `def greet:` and
  missing colons or bodies on recognized declarations. Deleting the colon
  after a complete header keeps its parameters and indented body in scope.
  Comments and quoted text are opaque, including entire formatted strings.
  An unclosed bracket or broken short formatted string can recover at a
  statement such as `def`, `class` or `return` on a later line. Diagnostics
  are capped at 64 per document.
- **Synchronization** uses Heme's negotiated UTF-8, UTF-16 or UTF-32 ranges.
  Heme applies each change in order. The server updates one index per open
  document after each committed change and discards it on close or invalidation.

### How edits update the index

The server compares the new text with Heme's previous snapshot, including
after a full-text replacement or a batch of edits. Identical text reuses
the index and republishes diagnostics with the new document version.

- For a [statement inside a function or class](src/body_edit.blood), the
  scanner checks both versions. If indentation, local bindings and the
  point where scanning resumes agree, it replaces just that statement's
  names, references and diagnostics. This also works inside multiline calls.
- Otherwise, the [module scanner](src/analysis.blood) restarts before the
  changed lines and continues until a safe top-level statement in the
  unchanged suffix. It keeps decorators, overloads and unfinished suites
  together. Edits that change byte lengths still require moving later ranges.
- A [change to module bindings or class members](src/incremental.blood)
  can affect earlier calls. The server then replays module bindings in
  source order and resolves references across the document again. For
  example, adding `name = 1` can hide a function used above the edit.

The cache holds statement offsets, module writes and restart positions
alongside the index. A missing or stale snapshot, a previous analysis limit
or a full set of 64 diagnostics triggers a clean scan on the next text
change. An unterminated construct can require scanning to the end of the file.

### Limits

This is a lexical index. It does not check Python syntax in general, infer
types, follow imports, resolve arbitrary instance attributes or inheritance,
or search across files. Forward references can precede runtime assignment.
There is no signature selection by argument type or navigation inside
formatted-string fields. Decorator aliases, dynamic rebinding, complex
targets and patterns, and `global`/`nonlocal` directives can yield missed or
inaccurate matches. After a dot at the end of a line, a following call can
resolve as a bare name if the known class has no matching member. This editing
heuristic can miss inherited or dynamic attributes. Unicode identifier
recognition uses Blood's character properties and exact spelling, without
Python's full XID and normalization rules.

Recovery skips ambiguous continuation lines. An unclosed bracket can still
absorb expressions, and an unfinished triple-quoted string can hide the
rest of a file. To bound synchronous work, the scanner limits each document to
250,000 tokens, 64 declaration or expression levels and 32 nested literal/field
frames. Exceeding a limit produces an informational diagnostic and no partial
index.

## Develop and verify

```sh
scripts/fetch.sh
blood check --frozen
blood test --frozen
blood lint --frozen
scripts/verify.sh
env -u DISPLAY scripts/test-editors.sh
```

The fetch step creates Blood's initial package receipt and checks that the
committed lockfile did not change. `verify.sh` runs the native, VM, release
and randomized tests and builds the server.

The editor test starts with [`scripts/test-package.sh`](scripts/test-package.sh).
Run that script separately to check the VSIX without starting VS Code. It
uses `unzip` to check that temporary drafts and extra binaries stay out of
the archive and that the bundled server and example match the originals.
The [extension manifest](editors/vscode/package.json) lists the files to ship.

The editor test exercises both the development copy and an isolated VSIX
installation in Restricted Mode. Each gets three fresh profiles to test
opening a Python file, running the example command and starting with a
user opt-out that conflicts with the workspace.
It checks navigation, Outline, completion, diagnostics, edits, undo, language
changes and live toggling. An independent hover provider stays available
when Heme is disabled. The test also checks that workspace files stay untouched.
It needs `timeout` and, on headless Linux, `xvfb-run` and `xauth`. Set
`VSCODE_BIN` to the VS Code executable if `code` is outside PATH.
`VSCODE_CLI` can select the installer separately. To run just the installed
tests on an existing archive, pass its path to `scripts/test-editors.sh`.

Use `blood bench --frozen --samples 15` to measure tokenization, snapshot
indexing and cached prefix completion. The [Blood benchmarks](bench/index.blood)
prepare the input outside the timed loop. They cover a module with 500
functions, 400 list comprehensions and 400 lambda calls, and a file with 400
multiline calls timed both with and without name resolution. The Unicode
benchmarks index a line of 100,000 emoji literals and convert 64 diagnostics,
with and without related bracket locations. Results depend on the host and
exclude transport time.

Use `blood bench --frozen -k edit` for the [edit benchmarks](bench/edits.blood).
They alternate between two prepared documents, including the cost of
finding the changed lines. Compare `edit_annotation` with `edit_rebuild` for a
500-function module. The same suite covers an inserted first line, a new
scope and a shadowed name. Use `blood bench --frozen -k method` to compare
changing one member call with rebuilding a class of 500 generated methods.

The [differential tests](src/incremental_tests.blood) compare the cached
index with a clean scan after each edit, including unresolved names and
binding order. The [client tests](src/incremental_client_tests.blood)
compare the editor responses with a fresh open in all three position
encodings. Run more edit streams with
`blood test --frozen --release -k incremental --tag property --seeds 4096`.

The [CI workflow](.github/workflows/ci.yml) pins the Blood setup action and
verifies a specific VS Code archive by SHA-256. It also runs ShellCheck and
the native tests under AddressSanitizer. The scripts do not publish anything.

## Heme integration and next steps

[Handlers](src/main.blood) register the lifecycle and navigation callbacks.
The [scanner](src/lexer.blood) and [index](src/index.blood) work with UTF-8
byte spans. [Outline and completion](src/navigation.blood) use Heme's typed
results and document position conversions. The small [VS Code client](editors/vscode/extension.cjs)
starts the process and delegates protocol handling to `vscode-languageclient`.
Position-based handlers reuse Heme's resolved byte offset. A mismatched
bracket diagnostic links to its opener in editors that support related
information.

Further work on this service and Heme includes the following.

- Typed signature-help and code-action handlers, for parameter hints and
  narrowly scoped repairs such as inserting a missing colon.
- Cancellation and background analysis with version checks for larger files.

## License

You may use the original code under either the [MIT License](LICENSE-MIT) or the [Apache License, Version 2.0](LICENSE-APACHE), at your option. The SPDX expression is `MIT OR Apache-2.0`. Third-party components retain their own licenses. See [third-party notices](THIRD-PARTY-NOTICES.md).
