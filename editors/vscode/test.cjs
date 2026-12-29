const assert = require('node:assert/strict')
const vscode = require('vscode')

async function waitFor(check, message) {
  for (let n = 0; n < 100; ++n) {
    if (await check()) return
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.fail(message)
}

exports.run = async function () {
  assert.equal(vscode.workspace.isTrusted, false, 'Exercise an untrusted folder')
  const extension = vscode.extensions.getExtension('heme-local.heme-python')
  assert.ok(extension, 'The installed extension must be enabled in Restricted Mode')
  assert.equal(extension.extensionPath, process.env.HEME_PYTHON_EXTENSION)
  const plain = await vscode.workspace.openTextDocument({ language: 'plaintext', content: 'def f(): pass' })
  await vscode.window.showTextDocument(plain)
  assert.equal(extension.isActive, false)
  const doc = await vscode.workspace.openTextDocument(process.env.HEME_PYTHON_FIXTURE)
  assert.equal(doc.languageId, 'python')
  const editor = await vscode.window.showTextDocument(doc)
  await waitFor(() => extension.isActive, 'Python language mode should activate the client')

  const command = (name, ...args) => vscode.commands.executeCommand('vscode.execute' + name + 'Provider', doc.uri, ...args)
  const diagnostics = () => vscode.languages.getDiagnostics(doc.uri).filter(d => d.source === 'heme-python')
  const word = (line, name) => {
    const start = doc.lineAt(line).text.indexOf(name)
    assert.notEqual(start, -1)
    return new vscode.Range(line, start, line, start + name.length)
  }
  const call = word(13, 'greet')
  const declaration = word(8, 'greet')
  await waitFor(async () => (await command('Definition', call.start)).length > 0, 'Server should be ready after activation')
  const locations = await command('Definition', call.start)
  assert.equal(locations.length, 1)
  assert.equal(locations[0].uri.toString(), doc.uri.toString())
  assert.ok(locations[0].range.isEqual(declaration))
  assert.equal((await command('Definition', word(14, 'greet').start)).length, 0)
  const hovers = await command('Hover', call.start)
  assert.ok(hovers.some(h => h.range.isEqual(call) && h.contents.some(c => c.value.replaceAll('&nbsp;', ' ').includes('friendly message'))))
  const refs = await command('Reference', declaration.start)
  assert.deepEqual(refs.map(r => r.range.start.line).sort((a, b) => a - b), [5, 8, 13])
  assert.ok(refs.every(r => doc.getText(r.range) === 'greet'))

  const outline = await command('DocumentSymbol')
  const cls = outline.find(s => s.name === 'Greeter')
  assert.equal(cls.kind, vscode.SymbolKind.Class)
  assert.equal(cls.children[0].kind, vscode.SymbolKind.Method)
  assert.equal(cls.children[0].name, 'welcome')
  assert.ok(cls.range.contains(cls.children[0].range))
  assert.ok(outline.some(s => s.name === 'greet' && s.selectionRange.isEqual(declaration)))
  assert.deepEqual(diagnostics(), [])

  // Change a definition and introduce an error after a non-BMP character in
  // one edit. A stale index would still link the old call or miss the new name.
  const end = doc.lineAt(13).range.end
  assert.ok(await editor.edit(edit => {
    edit.replace(declaration, 'greet_user')
    edit.insert(end, ']')
  }))
  await waitFor(() => diagnostics().length === 1, 'Expected an incremental diagnostic')
  const problem = diagnostics()[0]
  assert.equal(problem.severity, vscode.DiagnosticSeverity.Error)
  assert.equal(problem.code, 'unexpected-bracket')
  assert.ok(problem.range.start.isEqual(end))
  assert.equal(doc.getText(problem.range), ']')
  assert.equal((await command('Definition', call.start)).length, 0)
  const completed = await command('CompletionItem', call.start.translate(0, 3))
  const item = completed.items.find(i => i.label === 'greet_user' && i.kind === vscode.CompletionItemKind.Function)
  assert.ok(item, 'Expected a function completion from the updated index')
  const replace = item.range.replacing ?? item.range
  assert.ok(replace.isEqual(call))
  assert.ok(await editor.edit(edit => {
    edit.delete(problem.range)
    edit.replace(replace, item.insertText ?? item.label)
  }))
  await waitFor(() => diagnostics().length === 0, 'Expected diagnostics to clear on repair')
  const repaired = await command('Definition', call.start)
  assert.equal(repaired.length, 1)
  assert.equal(doc.getText(repaired[0].range), 'greet_user')
  console.log('Heme Python passed VSIX navigation, Outline, completion and UTF-16 edit tests')
}
