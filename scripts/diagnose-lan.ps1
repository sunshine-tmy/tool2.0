<# 只读采集：不关闭防火墙、不重置网络、不结束进程。故障时重启电脑前运行。 #>
param(
  [ValidateRange(1, 65535)][int]$Port = 46373,
  [string]$OutputPath = (Join-Path $env:TEMP ('toolbox-lan-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.json'))
)
$ErrorActionPreference = 'Stop'
function Read-Diagnostic([scriptblock]$Action) {
  try { & $Action } catch { @{ error = $_.Exception.Message } }
}
function Test-LanHttp([string]$Address) {
  $url = 'http://' + $Address + ':' + $Port + '/api/v1/health'
  $response = $null
  try {
    $request = [System.Net.HttpWebRequest]::Create($url)
    $request.Proxy = $null
    $request.Timeout = 3000
    $request.ReadWriteTimeout = 3000
    $request.AllowAutoRedirect = $false
    $response = $request.GetResponse()
    @{ url = $url; status = [int]$response.StatusCode }
  } catch { @{ url = $url; error = $_.Exception.Message } }
  finally { if ($null -ne $response) { $response.Close() } }
}
$listeners = @(Read-Diagnostic { Get-NetTCPConnection -State Listen -LocalPort $Port | Select-Object LocalAddress, LocalPort, OwningProcess })
$adapters = @(Read-Diagnostic { Get-NetIPConfiguration | ForEach-Object {
  [pscustomobject]@{ name = $_.InterfaceAlias; addresses = @($_.IPv4Address.IPAddress); gateway = @($_.IPv4DefaultGateway.NextHop) }
} })
$addresses = @('127.0.0.1') + @($adapters | ForEach-Object { $_.addresses } | Where-Object { $_ -match '^(10\.|172\.(1[6-9]|2[0-9]|3[01])\.|192\.168\.)' } | Select-Object -Unique -First 8)
$report = [ordered]@{
  checkedAt = (Get-Date).ToString('o')
  port = $Port
  listeners = $listeners
  adapters = $adapters
  adapterDrivers = @(Read-Diagnostic { Get-NetAdapter | Select-Object Name, Status, InterfaceDescription, LinkSpeed, DriverVersion, DriverDate })
  adapterBindings = @(Read-Diagnostic { Get-NetAdapterBinding | Where-Object Enabled | Select-Object Name, DisplayName, ComponentID })
  adapterPower = @(Read-Diagnostic { Get-NetAdapterPowerManagement | Select-Object Name, SelectiveSuspend, AllowComputerToTurnOffDevice, ArpOffload, NSOffload })
  profiles = @(Read-Diagnostic { Get-NetConnectionProfile | Select-Object InterfaceAlias, NetworkCategory, IPv4Connectivity })
  http = @($addresses | ForEach-Object { Test-LanHttp $_ })
  firewallProfiles = @(Read-Diagnostic { Get-NetFirewallProfile | Select-Object Name, Enabled, DefaultInboundAction })
  firewallRules = @(Read-Diagnostic {
    foreach ($entry in $listeners) {
      if ($entry.OwningProcess) {
        $owner = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $entry.OwningProcess)
        if ($owner.ExecutablePath) {
          Get-NetFirewallApplicationFilter -Program $owner.ExecutablePath |
            Get-NetFirewallRule | Select-Object DisplayName, Enabled, Profile, Direction, Action
        }
      }
    }
  })
  excludedPorts = @(Read-Diagnostic { netsh interface ipv4 show excludedportrange protocol=tcp })
  networkEvents = @(Read-Diagnostic {
    Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-NetworkProfile/Operational'; StartTime = (Get-Date).AddHours(-6) } -MaxEvents 30 |
      Select-Object TimeCreated, Id, LevelDisplayName
  })
  note = '本机 HTTP 成功不能证明其他设备可达；请同时记录远端地址和故障时间。报告包含本机局域网 IP，请仅发给可信维护人员。'
}
$report | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $OutputPath -Encoding UTF8
Write-Output ('诊断报告已保存：' + $OutputPath)
