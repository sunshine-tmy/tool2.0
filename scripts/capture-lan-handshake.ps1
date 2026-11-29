<# 管理员只读抓取指定设备的 TCP 包头；不修改网卡、防火墙、代理或 Winsock。 #>
param(
  [Parameter(Mandatory = $true)][string]$PeerAddress,
  [ValidateRange(15, 60)][int]$Seconds = 45,
  [Parameter(Mandatory = $true)][string]$OutputDirectory
)
$ErrorActionPreference = 'Stop'
$peerIp = $null
if (-not [Net.IPAddress]::TryParse($PeerAddress, [ref]$peerIp) -or $peerIp.AddressFamily -ne [Net.Sockets.AddressFamily]::InterNetwork) {
  throw 'PeerAddress 必须是一个 IPv4 地址。'
}
if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw 'Windows 网络抓包需要管理员权限。'
}
$outputRoot = [IO.Path]::GetFullPath($OutputDirectory)
New-Item -ItemType Directory -Path $outputRoot -Force | Out-Null
$traceFile = Join-Path $outputRoot 'lan-handshake.etl'
$statusFile = Join-Path $outputRoot 'status.json'
$traceStarted = $false
function Write-CaptureStatus([string]$Stage, [string]$Message) {
  @{ stage = $Stage; time = (Get-Date).ToString('o'); peer = $PeerAddress; message = $Message } |
    ConvertTo-Json | Set-Content -LiteralPath $statusFile -Encoding UTF8
}
try {
  Write-CaptureStatus 'starting' '正在启动指定设备 TCP 包头采集'
  # 54 字节保留普通以太网 IPv4/TCP 基本头；限定设备、TCP 和 8 MiB 循环文件。
  # 不使用 reset/remove，也不停止已有的其他跟踪会话；启动失败即退出。
  & netsh trace start capture=yes report=no persistent=no maxSize=8 fileMode=circular overwrite=no "traceFile=$traceFile" Ethernet.Type=IPv4 Protocol=TCP "IPv4.Address=$PeerAddress" PacketTruncateBytes=54 CaptureMultiLayer=yes 2>&1 |
    Set-Content -LiteralPath (Join-Path $outputRoot 'start.txt') -Encoding UTF8
  if ($LASTEXITCODE -ne 0) { throw '网络跟踪未能启动，请查看 start.txt；没有停止或覆盖其他会话。' }
  $traceStarted = $true
  Write-CaptureStatus 'capturing' '请让指定设备重新访问主机的 46373 和 46374 端口'
  Start-Sleep -Seconds $Seconds
} catch {
  Write-CaptureStatus 'failed' $_.Exception.Message
  throw
} finally {
  if ($traceStarted) {
    $currentTrace = & netsh trace show status 2>&1 | Out-String
    if ($currentTrace.IndexOf($traceFile, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
      Write-CaptureStatus 'stopping' '正在停止采集并保存事件，此阶段不再要求设备重试'
      & netsh trace stop 2>&1 | Set-Content -LiteralPath (Join-Path $outputRoot 'stop.txt') -Encoding UTF8
      Write-CaptureStatus 'converting' '采集完成，正在导出事件'
      & tracerpt.exe $traceFile -of XML -o (Join-Path $outputRoot 'events.xml') -y 2>&1 |
        Set-Content -LiteralPath (Join-Path $outputRoot 'convert.txt') -Encoding UTF8
      if ($LASTEXITCODE -eq 0) { Write-CaptureStatus 'complete' 'TCP 包头和事件已保存' }
      else { Write-CaptureStatus 'complete-etl' 'TCP 包头已保存，XML 转换未完成' }
    } else {
      Write-CaptureStatus 'session-changed' '当前跟踪会话已改变，未停止其他会话。'
    }
  }
}
