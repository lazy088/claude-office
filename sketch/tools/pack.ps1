# 打成给别人下载的压缩包：里面有程序、网页、三维库、字体、主角的模型和小模组，解压、双击就能玩。
# 用法：powershell -ExecutionPolicy Bypass -File sketch\tools\pack.ps1   出来的包在 dist 文件夹里
# 只用 Windows 自带的东西，不用另外装。工具和测试不进包；sketch\tools\pack 里的文件放到包的最外层。
param([string]$Name = 'Claude Office', [string]$Version = '0.3.0', [string]$Out)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$sketch = Split-Path $PSScriptRoot -Parent; $root = Split-Path $sketch -Parent
if (-not $Out) { $Out = Join-Path $root 'dist' }
$dir = "$($Name -replace '\s', '-')-$Version"; $zip = Join-Path $Out "$dir.zip"
$stage = Join-Path ([IO.Path]::GetTempPath()) ('cw-pack-' + [Guid]::NewGuid().ToString('N')); $top = Join-Path $stage $dir
[void][IO.Directory]::CreateDirectory($top); [void][IO.Directory]::CreateDirectory($Out)
function Copy-In([string]$from, [string]$to, [string[]]$skip) {
  $from = (Get-Item -LiteralPath $from).FullName
  foreach ($f in Get-ChildItem -LiteralPath $from -Recurse -File) {
    $rel = $f.FullName.Substring($from.Length + 1); if ($skip | Where-Object { $rel -like $_ }) { continue }
    $at = Join-Path (Join-Path $top $to) $rel; [void][IO.Directory]::CreateDirectory((Split-Path $at -Parent)); [IO.File]::Copy($f.FullName, $at)
  }
}
try {
  # 许可和署名要跟着包走，少一样都不打
  foreach ($f in 'LICENSE', 'CREDITS.md') { $at = Join-Path $root $f; if (-not [IO.File]::Exists($at)) { throw "项目最外层没有 $f" }; [IO.File]::Copy($at, (Join-Path $top $f)) }
  $ver = Join-Path $stage 'version.cs'      # 右键看属性时的版本号
  $num = $Version -replace '-.*$'; [IO.File]::WriteAllText($ver, "[assembly: System.Reflection.AssemblyVersion(""$num.0"")]`n[assembly: System.Reflection.AssemblyFileVersion(""$num"")]`n")
  & "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" -nologo -target:winexe -optimize+ -r:System.Windows.Forms.dll "-win32icon:$(Join-Path $root 'host\icon.ico')" "-out:$(Join-Path $top "$Name.exe")" (Join-Path $root 'host\host.cs') $ver
  if ($LASTEXITCODE) { throw '程序没编成' }
  Copy-In $sketch 'sketch' 'tools\*'
  $page = Join-Path $top 'sketch\index.html'; $html = [IO.File]::ReadAllText($page); $mark = 'data-version="自己编的"'
  if (-not $html.Contains($mark)) { throw "index.html 里没找到 $mark" }
  [IO.File]::WriteAllText($page, $html.Replace($mark, "data-version=""$Version"""), (New-Object Text.UTF8Encoding $false))      # 菜单的"设置"里看得到是第几版
  Copy-In (Join-Path $root 'claudeoffice') 'claudeoffice' 'tests\*', '.claude-plugin\types\*'
  Copy-In (Join-Path $PSScriptRoot 'pack') '.'
  if ([IO.File]::Exists($zip)) { [IO.File]::Delete($zip) }
  $z = [IO.Compression.ZipFile]::Open($zip, 'Create', [Text.Encoding]::UTF8)
  try {
    foreach ($f in Get-ChildItem -LiteralPath $top -Recurse -File | Sort-Object FullName) {
      [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($z, $f.FullName, $f.FullName.Substring($top.Length + 1).Replace('\', '/'), 'Optimal')
    }
  } finally { $z.Dispose() }
  $all = Get-ChildItem -LiteralPath $top -Recurse -File
  "{0}  {1:N1} MB，{2} 个文件，解开 {3:N1} MB" -f $zip, ((Get-Item -LiteralPath $zip).Length / 1MB), $all.Count, (($all | Measure-Object Length -Sum).Sum / 1MB)
  "SHA-256  " + (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLower()
} finally { [IO.Directory]::Delete($stage, $true) }
