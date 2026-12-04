$ErrorActionPreference = 'Stop'
$editorServer = Join-Path $PSScriptRoot 'server.mjs'
$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
if ($nodeCommand) {
    & $nodeCommand.Source $editorServer @args
} else {
    $codeNode = Join-Path $env:LOCALAPPDATA 'Programs\Microsoft VS Code\Code.exe'
    if (-not (Test-Path -LiteralPath $codeNode)) {
        throw 'Install Node.js 22 or newer, or VS Code, then run this command again.'
    }
    $previousElectron = $env:ELECTRON_RUN_AS_NODE
    try {
        $env:ELECTRON_RUN_AS_NODE = '1'
        & $codeNode $editorServer @args
    } finally {
        $env:ELECTRON_RUN_AS_NODE = $previousElectron
    }
}
