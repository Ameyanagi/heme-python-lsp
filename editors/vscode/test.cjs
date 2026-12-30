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
  // Accepting completion leaves the caret just before the opening parenthesis.
  const caret = word(13, 'greet_user').end
  const repaired = await command('Definition', caret)
  assert.equal(repaired.length, 1)
  assert.equal(doc.getText(repaired[0].range), 'greet_user')
  assert.ok((await command('Hover', caret)).some(h => h.range.isEqual(word(13, 'greet_user'))))
  const updated = await command('Reference', caret)
  assert.deepEqual(updated.map(r => r.range.start.line).sort((a, b) => a - b), [8, 13])

  // Keep a malformed f-string open while using symbols on subsequent lines.
  const source = [
    'class Foo: pass',
    'class Box:',
    '    @property',
    '    def value(self) -> Foo: return Foo()',
    '    @value.setter',
    '    def value(self, item: Foo): pass',
    '    def assign(self):',
    '        self.slot: Foo = Foo()',
    '        self.value = self.slot',
    '        return self.value',
    'bad = f"{1:>10"',
    'def recovered(): pass',
    'recovered()',
    'values = [rec(x) for x in data]'
  ].join('\n')
  const whole = new vscode.Range(new vscode.Position(0, 0), doc.lineAt(doc.lineCount - 1).range.end)
  assert.ok(await editor.edit(edit => edit.replace(whole, source)))
  await waitFor(() => diagnostics().some(d => d.code === 'unterminated-string'), 'Expected an unfinished f-string')
  for (const [line, name, target] of [[7, 'Foo', 0], [8, 'value', 5], [9, 'value', 3], [12, 'recovered', 11]]) {
    const found = await command('Definition', word(line, name).end)
    assert.equal(found.length, 1)
    assert.ok(found[0].range.isEqual(word(target, name)), 'Unexpected target for ' + name)
  }
  const inside = await command('CompletionItem', word(13, 'rec').end)
  assert.ok(inside.items.some(i => i.label === 'recovered' && i.kind === vscode.CompletionItemKind.Function))
  assert.ok(await editor.edit(edit => edit.replace(doc.lineAt(10).range, 'fixed = f"{1:>10}"')))
  await waitFor(() => diagnostics().length === 0, 'Expected the repaired f-string to clear the diagnostic')
  assert.ok(await editor.edit(edit => edit.replace(doc.lineAt(10).range, 'x = "🍜"; y = [1)')))
  await waitFor(() => diagnostics().some(d => d.code === 'mismatched-bracket'), 'Expected a bracket mismatch')
  const mismatch = diagnostics().find(d => d.code === 'mismatched-bracket')
  assert.equal(doc.getText(mismatch.range), ')')
  assert.equal(mismatch.relatedInformation?.length, 1)
  const opener = mismatch.relatedInformation[0].location
  assert.equal(opener.uri.toString(), doc.uri.toString())
  assert.equal(doc.getText(opener.range), '[')
  assert.ok(await editor.edit(edit => edit.replace(mismatch.range, ']')))
  await waitFor(() => diagnostics().length === 0, 'Expected a repaired bracket to clear the diagnostic')

  // An omitted colon and closer should not hide later symbols or let
  // parameters and generator targets resolve to an unrelated function.
  const partial = [
    'def user(): pass',
    'def run(user)',
    '    return user()',
    'class C:',
    '    def go(self, flag):',
    '        if self. and flag: pass',
    '        print(self.',
    '    def ready(self): pass',
    'next(user for user in users if user.id == 1).name = "n"',
    'user()'
  ].join('\n')
  const all = new vscode.Range(new vscode.Position(0, 0), doc.lineAt(doc.lineCount - 1).range.end)
  assert.ok(await editor.edit(edit => edit.replace(all, partial)))
  await waitFor(() => diagnostics().length === 2, 'Expected the two structural errors')
  assert.deepEqual(diagnostics().map(d => d.code).sort(), ['missing-colon', 'unclosed-bracket'])
  const recoveredOutline = await command('DocumentSymbol')
  const run = recoveredOutline.find(s => s.name === 'run')
  assert.equal(run.detail, '(user)')
  assert.ok(run.range.contains(word(2, 'user')))
  const methods = recoveredOutline.find(s => s.name === 'C').children
  assert.deepEqual(methods.map(m => m.name), ['go', 'ready'])
  assert.equal((await command('Definition', word(2, 'user').end)).length, 0)
  const uses = await command('Reference', word(0, 'user').end)
  assert.deepEqual(uses.map(u => u.range.start.line).sort((a, b) => a - b), [0, 9])
  for (const line of [5, 6]) {
    const at = word(line, 'self.').end
    const choices = await command('CompletionItem', at, '.')
    const members = choices.items.filter(i => i.kind === vscode.CompletionItemKind.Method)
    assert.deepEqual(members.map(m => m.label).sort(), ['go', 'ready'])
    for (const member of members) {
      const edit = member.range.replacing ?? member.range
      assert.ok(edit.isEmpty && edit.start.isEqual(at))
    }
  }
  assert.ok(await editor.edit(edit => {
    edit.insert(doc.lineAt(1).range.end, ':')
    edit.insert(word(5, 'self.').end, 'ready()')
    edit.insert(word(6, 'self.').end, 'ready())')
  }))
  await waitFor(() => diagnostics().length === 0, 'The header and call repairs should clear both errors')
  const ready = await command('Definition', word(6, 'ready').end)
  assert.equal(ready.length, 1)
  assert.ok(ready[0].range.isEqual(word(7, 'ready')))

  const headers = [
    'class Foo: pass',
    'def run(match):',
    '    match[0]: Foo = Foo()',
    '    return Foo()',
    'd = {"k": f"{1:10"}',
    'def survive(',
    '    item: Foo,',
    ') -> Foo: return item',
    'class View(Fo'
  ].join('\n')
  const current = new vscode.Range(new vscode.Position(0, 0), doc.lineAt(doc.lineCount - 1).range.end)
  assert.ok(await editor.edit(edit => edit.replace(current, headers)))
  await waitFor(() => diagnostics().length === 2, 'Expected a broken format specifier and an open base list')
  assert.deepEqual(diagnostics().map(d => d.code).sort(), ['unclosed-bracket', 'unterminated-string'])
  const annotated = await command('Definition', word(3, 'Foo').start)
  assert.equal(annotated.length, 1)
  assert.ok(annotated[0].range.isEqual(word(0, 'Foo')))
  const surviving = (await command('DocumentSymbol')).find(s => s.name === 'survive')
  assert.equal(surviving.detail, '(item: Foo,) -> Foo')
  const base = await command('CompletionItem', word(8, 'Fo').end)
  assert.ok(base.items.some(i => i.label === 'Foo' && i.kind === vscode.CompletionItemKind.Class))
  assert.ok(await editor.edit(edit => {
    edit.replace(doc.lineAt(4).range, 'd = {"k": f"{1:10}"}')
    edit.insert(doc.lineAt(8).range.end, 'o): pass')
  }))
  await waitFor(() => diagnostics().length === 0, 'Expected a valid dictionary and completed class header')
  console.log('Heme Python passed VSIX navigation, Outline, completion and UTF-16 edit tests')
}
