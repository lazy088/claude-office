# 把网页要用的三维库和字体取到 sketch\lib\，下载包里带着它们，断网也能开。平时不用跑，换版本时才跑。
# 换版本：改下面的版本号，跑一遍，再把 sketch\index.html 里的版本号一起改掉，删掉 sketch\lib 里旧的那个文件夹。
# 都从 jsdelivr 取，文件夹的样子和它那边一模一样；每个文件都跟它登记的 SHA-256 对过，对不上就不放进来。许可文件一起带上。
param([string]$Stage = (Join-Path $env:TEMP ('cw-lib-' + [Guid]::NewGuid().ToString('N'))))
$ErrorActionPreference = 'Stop'
$lib = Join-Path (Split-Path $PSScriptRoot -Parent) 'lib'
$want = [ordered]@{
  'three@0.188.0'                       = 'build/three.module.js', 'build/three.core.js', 'examples/jsm/geometries/RoundedBoxGeometry.js', 'examples/jsm/loaders/GLTFLoader.js', 'examples/jsm/utils/BufferGeometryUtils.js', 'examples/jsm/utils/SkeletonUtils.js'
  '@pixiv/three-vrm@3.7.0'              = , 'lib/three-vrm.module.js'
  '@fontsource/smiley-sans@5.2.2'       = , 'index.css'
  '@fontsource/noto-sans-sc@5.3.2'      = '500.css', '700.css'
  '@fontsource/jetbrains-mono@5.3.1'    = , '500.css'
}
if (Test-Path -LiteralPath $Stage) { throw "这个文件夹已经有了，换一个空的：$Stage" }
[void][IO.Directory]::CreateDirectory($Stage)

function Get-Files([string[]]$paths) {
  $list = Join-Path $Stage 'list.txt'
  $text = foreach ($p in $paths) { "url = ""https://cdn.jsdelivr.net/npm/$p""`noutput = ""$((Join-Path $Stage $p).Replace('\', '/'))""" }
  [IO.File]::WriteAllText($list, ($text -join "`n"), (New-Object Text.UTF8Encoding $false))
  & "$env:WINDIR\System32\curl.exe" --silent --show-error --fail --location --retry 4 --retry-all-errors --create-dirs --parallel --parallel-max 12 --config $list
  if ($LASTEXITCODE) { throw '有文件没取到，看看网络再跑一次' }
}

$all = @{}
foreach ($pkg in $want.Keys) {
  $book = & "$env:WINDIR\System32\curl.exe" --silent --show-error --fail --retry 4 --retry-all-errors "https://data.jsdelivr.com/v1/packages/npm/${pkg}?structure=flat"
  if ($LASTEXITCODE) { throw "没取到 $pkg 的清单" }
  foreach ($f in (($book -join "`n") | ConvertFrom-Json).files) { $all["$pkg$($f.name)"] = $f }
}
$first = foreach ($pkg in $want.Keys) { foreach ($f in @($want[$pkg]) + 'LICENSE') { "$pkg/$f" } }
Get-Files $first
# 字体清单里点到名的那些小文件。只要 woff2，新一点的浏览器都认
$fonts = foreach ($css in $first | Where-Object { $_ -like '*.css' }) {
  $dir = $css.Substring(0, $css.LastIndexOf('/'))
  foreach ($m in [regex]::Matches([IO.File]::ReadAllText((Join-Path $Stage $css)), 'url\(\./(files/[\w.-]+\.woff2)\)')) { "$dir/$($m.Groups[1].Value)" }
}
$fonts = $fonts | Sort-Object -Unique
Get-Files $fonts

$sha = [Security.Cryptography.SHA256]::Create(); $size = 0
foreach ($p in $first + $fonts) {
  $b = [IO.File]::ReadAllBytes((Join-Path $Stage $p)); $size += $b.Length
  if (-not $all[$p] -or [Convert]::ToBase64String($sha.ComputeHash($b)) -ne $all[$p].hash) { throw "和登记的对不上：$p" }
}
foreach ($p in $first + $fonts) {
  $to = Join-Path $lib $p; [void][IO.Directory]::CreateDirectory((Split-Path $to -Parent)); [IO.File]::WriteAllBytes($to, [IO.File]::ReadAllBytes((Join-Path $Stage $p)))
}
"{0} 个文件，{1:N1} MB，都对过了  {2}" -f ($first.Count + $fonts.Count), ($size / 1MB), $lib
