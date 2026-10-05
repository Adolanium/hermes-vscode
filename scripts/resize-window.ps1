# Resizes the main window of the VS Code instance whose command line contains -Profile (an isolated
# --user-data-dir), so README screenshots have a consistent size. Size is in physical pixels.
param([Parameter(Mandatory)] [string]$Profile, [int]$Width = 1440, [int]$Height = 900)
Add-Type @"
using System; using System.Runtime.InteropServices;
public class Win { [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int ht, bool repaint); }
"@
$ids = Get-CimInstance Win32_Process -Filter "name='Code.exe'" | Where-Object { $_.CommandLine -like "*$Profile*" } | ForEach-Object ProcessId
$p = Get-Process -Id $ids -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if (-not $p) { Write-Error "No window for profile $Profile"; exit 1 }
[Win]::MoveWindow($p.MainWindowHandle, 40, 40, $Width, $Height, $true) | Out-Null
"resized $($p.MainWindowTitle)"
