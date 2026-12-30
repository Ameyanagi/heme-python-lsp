const { readFile } = require('node:fs/promises')
const path = require('node:path')
const vscode = require('vscode')
const {
  CloseAction, ErrorAction, LanguageClient, RevealOutputChannelOn, State, TransportKind
} = require('vscode-languageclient/node')

const messages = vscode.env.language.startsWith('ja') ? require('./package.nls.ja.json') : require('./package.nls.json')
const documentSelector = ['file', 'untitled'].map(scheme => ({ language: 'python', scheme }))
const states = {
  [State.Starting]: 'starting',
  [State.Running]: 'active',
  [State.StartFailed]: 'failed',
  [State.Stopped]: 'stopped'
}

async function openExample() {
  const content = await readFile(path.join(__dirname, 'examples', 'greeter.py'), 'utf8')
  const doc = await vscode.workspace.openTextDocument({ language: 'python', content })
  const call = doc.positionAt(doc.getText().indexOf('greet("Ada")'))
  await vscode.window.showTextDocument(doc, { preview: false, selection: new vscode.Range(call, call) })
}

function showState(status, state) {
  const unavailable = state === 'failed' || state === 'stopped'
  const { Information, Warning } = vscode.LanguageStatusSeverity
  status.busy = state === 'starting'
  status.severity = unavailable ? Warning : Information
  status.text = messages['status.' + state]
  status.detail = messages[unavailable ? 'status.unavailable' : state === 'off' ? 'status.disabled' : 'status.local']
}

function analysisEnabled() {
  // Read only the user's machine setting, even if a folder tries to override it.
  const { defaultValue, globalValue = defaultValue } = vscode.workspace.getConfiguration('heme-python').inspect('enabled')
  return globalValue === true
}

class PythonClient extends LanguageClient {
  constructor(command, outputChannel) {
    super(
      'heme-python', 'Heme Python',
      { command, transport: TransportKind.stdio, options: { cwd: path.dirname(command) } },
      {
        documentSelector, outputChannel, revealOutputChannelOn: RevealOutputChannelOn.Never,
        initializationFailedHandler: () => false,
        errorHandler: {
          error: () => ({ action: ErrorAction.Shutdown }),
          closed: () => ({ action: CloseAction.DoNotRestart })
        }
      }
    )
  }

  // The client forces notifications for some startup failures. Keep those
  // errors in Language Status and Output, including when Pylance is active.
  error(message, data) {
    super.error(message, data, false)
  }
}

let shutdown

exports.activate = function (context) {
  const status = vscode.languages.createLanguageStatusItem('heme-python', documentSelector)
  status.name = 'Heme Python'
  status.command = {
    command: 'workbench.action.openSettings', title: messages['status.settings'], arguments: ['heme-python.enabled']
  }
  const outputChannel = vscode.window.createOutputChannel('Heme Python', { log: true })
  const command = context.asAbsolutePath('bin/linux-x64/heme-python-lsp')
  let current
  let enabled
  let pending = Promise.resolve()

  // Finish shutdown before starting a replacement. A failed client can
  // be retried by switching analysis off and on, without a window reload.
  function configure(next) {
    if (enabled === next) return pending
    enabled = next
    pending = pending.then(async () => {
      if (!next) {
        const previous = current
        current = undefined
        previous?.listener.dispose()
        if (previous?.client.isRunning()) await previous.client.stop()
        showState(status, 'off')
      } else if (enabled) {
        const client = new PythonClient(command, outputChannel)
        const listener = client.onDidChangeState(({ newState }) => showState(status, states[newState]))
        current = { client, listener }
        await client.start()
      }
    }).catch(error => {
      outputChannel.error(error)
      showState(status, next ? 'failed' : 'stopped')
    })
    return pending
  }

  context.subscriptions.push(
    status, outputChannel,
    vscode.commands.registerCommand('heme-python.openExample', openExample),
    vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('heme-python.enabled')) configure(analysisEnabled())
    })
  )
  shutdown = () => configure(false)
  return configure(analysisEnabled())
}

exports.deactivate = () => shutdown?.()
