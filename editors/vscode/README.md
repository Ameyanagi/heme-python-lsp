# Heme Python

A Linux x64 extension for quick, single-file navigation in Python source.
It ships a native Blood language server and uses the editor's Python language
mode. It never starts Python, imports modules or executes the document.

## Try it without creating a file

Run **Heme Python: Open Example** (**Heme Python: サンプルを開く**) from the
Command Palette. It opens an unsaved Python tab with the cursor on a call
to `greet`. Press **F12** to jump to its declaration or **Shift+F12** to
find its uses. Hover for the signature and first docstring line. Use Outline
to find `Greeter.welcome`, or type `gre` and press **Ctrl+Space** for local
completions. Add `]` at the end of the call and undo the edit to see a
diagnostic appear and clear.

## Using Pylance or another Python language server

Heme Python is enabled by default for local and unsaved Python documents.
If results overlap, open **Language Status** in a Python tab, choose
**Manage Heme Python Analysis** and uncheck `heme-python.enabled` in User
Settings. This stops Heme and removes its results immediately. The example
command still works. Turn analysis on again to index open tabs without
reloading VS Code. Workspace settings cannot enable Heme or change its
executable. Heme works in Restricted Mode and leaves other extensions alone.

If startup fails or the server stops unexpectedly, see **Heme Python** in
the Output panel. Switch analysis off and on to retry.

Analysis is lexical. There is no environment discovery, type inference or
cross-file resolution. Completions and references can be incomplete,
especially for dynamic bindings and interpolation.

See the [project and build instructions](https://github.com/Ameyanagi/heme-python-lsp).
