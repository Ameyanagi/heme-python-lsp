# Heme Python

A Linux x64 extension for quick, single-file navigation in Python source.
It ships a native Blood language server and uses the editor's Python language
mode. It never starts Python, imports modules or executes the document.

Try Go to Definition or Find All References on a function call. Hover for
the signature and first docstring line, or use Outline to find a method.
Start typing a local function or class name and invoke completion. The server
also checks delimiters, string termination and common declaration mistakes.

Analysis is lexical. There is no environment discovery, type inference or
cross-file resolution. Completions and references can be incomplete,
especially for dynamic bindings and interpolation. Other Python language
extensions may contribute additional results.

See the [project and build instructions](https://github.com/Ameyanagi/heme-python-lsp).
