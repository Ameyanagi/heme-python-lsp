const path = require('node:path')
const { LanguageClient, TransportKind } = require('vscode-languageclient/node')

let client

exports.activate = async function (context) {
  const command = context.asAbsolutePath('bin/linux-x64/heme-python-lsp')
  client = new LanguageClient(
    'heme-python', 'Heme Python',
    { command, transport: TransportKind.stdio, options: { cwd: path.dirname(command) } },
    { documentSelector: ['file', 'untitled'].map(scheme => ({ language: 'python', scheme })) }
  )
  await client.start()
}

exports.deactivate = () => client?.stop()
