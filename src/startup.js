import { execFileSync } from 'node:child_process';
import { win32 } from 'node:path';

// Resolve the current user's Startup folder through the shell, including redirected
// profiles. Only replace/remove a shortcut carrying our ownership marker.
export function shortcut(enabled, script, execute = execFileSync, root = process.env.SystemRoot) {
  // Paths are data, never PowerShell source. ASCII JSON also survives legacy console code pages.
  const input = JSON.stringify([process.execPath, script]).replace(/[^ -~]/g,
    c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  const action = enabled ? `
    $paths = ConvertFrom-Json -InputObject ([Console]::In.ReadToEnd())
    $link.TargetPath = $paths[0]
    $link.Arguments = ([string][char]34) + $paths[1] + ([char]34) + ' run'
    $link.Description = $marker
    $link.WindowStyle = 7
    $link.Save()
    $check = $shell.CreateShortcut($path)
    if (!(Test-Path -LiteralPath $path) -or $check.Description -ne $marker -or
        $check.TargetPath -ne $link.TargetPath -or $check.Arguments -ne $link.Arguments) { throw 'Shortcut failed' }
  ` : `
    if ($exists) { Remove-Item -LiteralPath $path }
    if (Test-Path -LiteralPath $path) { throw 'Shortcut remains' }
  `;
  const command = `
    $ErrorActionPreference = 'Stop'
    $shell = New-Object -ComObject WScript.Shell
    $folder = [Environment]::GetFolderPath('Startup')
    if (!$folder) { throw 'No Startup folder' }
    $path = Join-Path $folder 'Simlink MCP Recorder.lnk'
    $marker = 'Simlink MCP per-user recorder'
    $exists = Test-Path -LiteralPath $path
    $link = $shell.CreateShortcut($path)
    if ($exists -and $link.Description -ne $marker) { throw 'Shortcut name already in use' }
    ${action}`;
  execute(win32.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', command], { input, windowsHide: true, stdio: 'pipe', timeout: 15000 });
}
