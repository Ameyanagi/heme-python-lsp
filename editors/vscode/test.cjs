const assert = require('node:assert/strict')
const { readFileSync, realpathSync } = require('node:fs')
const path = require('node:path')
const vscode = require('vscode')

async function waitFor(check, message) {
  for (let n = 0; n < 100; ++n) {
    if (await check()) return
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.fail(message)
}

const problems = doc => vscode.languages.getDiagnostics(doc.uri).filter(d => d.source === 'heme-python')
const definitions = (doc, at) => vscode.commands.executeCommand('vscode.executeDefinitionProvider', doc.uri, at)

async function exerciseExample(extension, disabled) {
  const config = () => vscode.workspace.getConfiguration('heme-python')
  const setEnabled = value => config().update('enabled', value, vscode.ConfigurationTarget.Global)
  const original = config().inspect('enabled').globalValue
  assert.equal(original, disabled ? false : undefined)
  const source = readFileSync(path.join(process.env.HEME_PYTHON_EXTENSION, 'examples', 'greeter.py'), 'utf8')
  await vscode.commands.executeCommand('heme-python.openExample')
  await waitFor(() => extension.isActive, 'The example command should activate Heme Python')
  let editor = vscode.window.activeTextEditor
  let doc = editor.document
  assert.ok(doc.isUntitled && doc.isDirty)
  assert.equal(doc.languageId, 'python')
  assert.equal(doc.getText(), source)
  const call = doc.positionAt(source.indexOf('greet("Ada")'))
  const target = doc.positionAt(source.indexOf('greet(name:'))
  assert.ok(editor.selection.isEmpty && editor.selection.active.isEqual(call))
  // The workspace file has its own greet declaration and a structural
  // error. An open file and an unsaved tab must have independent results.
  const other = await vscode.workspace.openTextDocument(process.env.HEME_PYTHON_FIXTURE)
  const otherCall = new vscode.Position(1, 0)
  const otherSilent = async () => problems(other).length === 0 && (await definitions(other, otherCall)).length === 0
  const active = async () => {
    const found = await definitions(doc, call)
    return found.length === 1 && found[0].uri.toString() === doc.uri.toString() && found[0].range.start.isEqual(target)
  }
  const silent = async () => problems(doc).length === 0 && (await definitions(doc, call)).length === 0
  const issue = () => problems(doc).length === 1 && problems(doc)[0].code === 'unexpected-bracket'
  const appendError = async () => {
    assert.ok(await editor.edit(edit => edit.insert(doc.lineAt(call.line).range.end, ']')))
  }

  if (disabled) {
    // Activation has settled. The folder explicitly requests analysis,
    // but the user's opt-out must leave this draft without a provider.
    await appendError()
    assert.ok(await silent(), 'A workspace setting must not enable the server')
    assert.ok(await otherSilent())
    await setEnabled(true)
  } else {
    await waitFor(active, 'F12 should work from a cold example command')
    await appendError()
  }
  await waitFor(issue, 'Expected the right bracket to be marked in the unsaved sample')
  await waitFor(active, 'An already open document should be indexed on start')
  await waitFor(() => problems(other).length === 1, 'The open file should receive its own diagnostic')
  const targets = await definitions(other, otherCall)
  assert.equal(targets.length, 1)
  assert.equal(targets[0].uri.toString(), other.uri.toString())
  assert.equal(targets[0].range.start.line, 0)
  await vscode.commands.executeCommand('undo')
  await waitFor(() => doc.getText() === source && problems(doc).length === 0, 'Undo should repair the sample')
  assert.ok(await active())

  await appendError()
  await waitFor(issue, 'Expected a fresh diagnostic before switching languages')
  doc = await vscode.languages.setTextDocumentLanguage(doc, 'plaintext')
  assert.equal(doc.languageId, 'plaintext')
  await waitFor(silent, 'Plain text should lose diagnostics and navigation')
  assert.equal(problems(other).length, 1, 'Changing one tab to plain text must not affect the other file')
  doc = await vscode.languages.setTextDocumentLanguage(doc, 'python')
  editor = await vscode.window.showTextDocument(doc)
  await waitFor(issue, 'Restoring Python mode should analyze the same text again')
  assert.ok(await active())

  // Exercise coexistence without downloading another Python extension.
  const peer = vscode.languages.registerHoverProvider({ language: 'python', scheme: 'untitled' }, {
    provideHover: () => new vscode.Hover('IndependentProvider')
  })
  const hoverSources = async () => {
    const hovers = await vscode.commands.executeCommand('vscode.executeHoverProvider', doc.uri, call)
    return hovers.map(h => {
      const text = h.contents.map(c => c.value).join(' ').replaceAll('&nbsp;', ' ')
      if (text.includes('IndependentProvider')) return 'peer'
      if (text.includes('friendly message')) return 'heme'
      return text
    }).sort()
  }
  try {
    assert.deepEqual(await hoverSources(), ['heme', 'peer'])
    await setEnabled(false)
    await waitFor(silent, 'Turning analysis off should clear existing diagnostics and providers')
    await waitFor(otherSilent, 'Turning analysis off applies to all open documents')
    assert.deepEqual(await hoverSources(), ['peer'])
    await appendError()
    assert.ok(await silent())
    await setEnabled(true)
    await waitFor(() => problems(doc).length === 2, 'Turning analysis on should include edits made while off')
    assert.ok(await active(), 'Restart must register one provider for this unsaved document')
    assert.deepEqual(await hoverSources(), ['heme', 'peer'])
  } finally {
    peer.dispose()
  }
  await setEnabled(original)
  if (disabled) await waitFor(silent, 'The original opt-out must take effect again')
  const edited = doc.getText()
  await vscode.commands.executeCommand('heme-python.openExample', vscode.Uri.file(process.env.HEME_PYTHON_FIXTURE))
  const fresh = vscode.window.activeTextEditor.document
  assert.ok(fresh.isUntitled && fresh.languageId === 'python')
  assert.notEqual(fresh.uri.toString(), doc.uri.toString())
  assert.equal(fresh.getText(), source)
  assert.ok(!doc.isClosed && doc.getText() === edited, 'Do not replace a previous unsaved draft')
}

async function exerciseFile(extension) {
  const doc = await vscode.workspace.openTextDocument(process.env.HEME_PYTHON_FIXTURE)
  assert.equal(doc.languageId, 'python')
  const editor = await vscode.window.showTextDocument(doc)
  await waitFor(() => extension.isActive, 'Python language mode should activate the client')

  const command = (name, ...args) => vscode.commands.executeCommand('vscode.execute' + name + 'Provider', doc.uri, ...args)
  const diagnostics = () => problems(doc)
  const replaceDocument = async text => {
    const all = new vscode.Range(new vscode.Position(0, 0), doc.lineAt(doc.lineCount - 1).range.end)
    assert.ok(await editor.edit(edit => edit.replace(all, text)))
  }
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
  await replaceDocument(source)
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
  await replaceDocument(partial)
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
    'class Generic[Foo]: value: Foo',
    'class View(Fo'
  ].join('\n')
  await replaceDocument(headers)
  await waitFor(() => diagnostics().length === 2, 'Expected a broken format specifier and an open base list')
  assert.deepEqual(diagnostics().map(d => d.code).sort(), ['unclosed-bracket', 'unterminated-string'])
  const annotated = await command('Definition', word(3, 'Foo').start)
  assert.equal(annotated.length, 1)
  assert.ok(annotated[0].range.isEqual(word(0, 'Foo')))
  const surviving = (await command('DocumentSymbol')).find(s => s.name === 'survive')
  assert.equal(surviving.detail, '(item: Foo,) -> Foo')
  assert.equal((await command('Definition', doc.lineAt(8).range.end)).length, 0)
  const base = await command('CompletionItem', word(9, 'Fo').end)
  assert.ok(base.items.some(i => i.label === 'Foo' && i.kind === vscode.CompletionItemKind.Class))
  assert.ok(await editor.edit(edit => {
    edit.replace(doc.lineAt(4).range, 'd = {"k": f"{1:10}"}')
    edit.insert(doc.lineAt(9).range.end, 'o): pass')
  }))
  await waitFor(() => diagnostics().length === 0, 'Expected a valid dictionary and completed class header')
}

exports.run = async function () {
  assert.equal(vscode.workspace.isTrusted, false, 'Exercise an untrusted folder')
  const extension = vscode.extensions.getExtension('heme-local.heme-python')
  assert.ok(extension, 'Heme Python must be enabled in Restricted Mode')
  assert.equal(realpathSync(extension.extensionPath), process.env.HEME_PYTHON_EXTENSION)
  const en = require(path.join(extension.extensionPath, 'package.nls.json'))
  const ja = require(path.join(extension.extensionPath, 'package.nls.ja.json'))
  assert.deepEqual(Object.keys(ja).sort(), Object.keys(en).sort())
  assert.ok(Object.keys(en).every(key => en[key] && ja[key] && en[key] !== ja[key]))
  const { configuration, commands } = extension.packageJSON.contributes
  assert.equal(configuration.properties['heme-python.enabled'].scope, 'machine')
  const { title } = commands.find(c => c.command === 'heme-python.openExample')
  assert.ok([en['command.openExample'], ja['command.openExample']].includes(title.value ?? title))
  const plain = await vscode.workspace.openTextDocument({ language: 'plaintext', content: 'def f(): pass\nf()]' })
  await vscode.window.showTextDocument(plain)
  assert.equal((await definitions(plain, new vscode.Position(1, 0))).length, 0)
  assert.deepEqual(problems(plain), [])
  assert.equal(extension.isActive, false, 'Plain text must leave the extension cold')
  const start = process.env.HEME_PYTHON_START
  if (start === 'language') await exerciseFile(extension)
  else await exerciseExample(extension, start === 'disabled')
  assert.equal(extension.isActive, true)
  assert.deepEqual(problems(plain), [])
  console.log('Heme Python passed ' + start)
}
