[CmdletBinding()]
param(
    [int[]]$KnownPort = @(9229, 11711),
    [ValidateRange(100, 5000)]
    [int]$TimeoutMs = 600
)

$ErrorActionPreference = 'Stop'

function Get-HttpText {
    param(
        [Parameter(Mandatory)]
        [string]$Uri,
        [Parameter(Mandatory)]
        [int]$RequestTimeoutMs
    )

    [void](Add-Type -AssemblyName System.Net.Http -ErrorAction SilentlyContinue)
    $client = [System.Net.Http.HttpClient]::new()
    try {
        $client.Timeout = [TimeSpan]::FromMilliseconds($RequestTimeoutMs)
        return $client.GetStringAsync($Uri).GetAwaiter().GetResult()
    }
    finally {
        $client.Dispose()
    }
}

function Add-CandidatePort {
    param(
        [Parameter(Mandatory)]
        [hashtable]$Candidates,
        [Parameter(Mandatory)]
        [int]$Port,
        [Parameter(Mandatory)]
        [string]$Source,
        [string]$OwnerName,
        [int]$OwnerPid = 0
    )

    if ($Port -lt 1 -or $Port -gt 65535) {
        return
    }

    $key = [string]$Port
    if (-not $Candidates.ContainsKey($key)) {
        $Candidates[$key] = [ordered]@{
            port = $Port
            sources = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
            owners = [System.Collections.Generic.List[object]]::new()
        }
    }

    [void]$Candidates[$key].sources.Add($Source)
    if ($OwnerName) {
        $alreadyAdded = $Candidates[$key].owners | Where-Object { $_.pid -eq $OwnerPid -and $_.name -eq $OwnerName }
        if (-not $alreadyAdded) {
            $Candidates[$key].owners.Add([pscustomobject]@{ name = $OwnerName; pid = $OwnerPid })
        }
    }
}

$candidatePorts = @{}
$processes = @()

try {
    $processes = Get-CimInstance Win32_Process | Where-Object {
        $_.Name -match '^(Codex|ChatGPT)(\.exe)?$' -or
        ($_.ExecutablePath -and $_.ExecutablePath -match '(?i)[\\/](Codex|ChatGPT)(\.exe)?$')
    }
}
catch {
    $processes = @()
}

foreach ($process in $processes) {
    if ($process.CommandLine) {
        $matches = [regex]::Matches(
            $process.CommandLine,
            '(?i)--remote-debugging-port(?:=|\s+)(?<port>\d{1,5})'
        )
        foreach ($match in $matches) {
            Add-CandidatePort -Candidates $candidatePorts -Port ([int]$match.Groups['port'].Value) `
                -Source 'process-command-line' -OwnerName $process.Name -OwnerPid ([int]$process.ProcessId)
        }
    }
}

if ($processes.Count -gt 0) {
    $processIds = @($processes | ForEach-Object { [int]$_.ProcessId })
    try {
        $listeners = Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object {
            $processIds -contains [int]$_.OwningProcess -and
            $_.LocalAddress -in @('127.0.0.1', '::1')
        }
        foreach ($listener in $listeners) {
            $owner = $processes | Where-Object { [int]$_.ProcessId -eq [int]$listener.OwningProcess } | Select-Object -First 1
            Add-CandidatePort -Candidates $candidatePorts -Port ([int]$listener.LocalPort) `
                -Source 'process-loopback-listener' -OwnerName $owner.Name -OwnerPid ([int]$listener.OwningProcess)
        }
    }
    catch {
        # Command-line and verified known-port discovery remain available.
    }
}

foreach ($port in $KnownPort) {
    Add-CandidatePort -Candidates $candidatePorts -Port $port -Source 'known-candidate'
}

$verified = [System.Collections.Generic.List[object]]::new()

foreach ($entry in $candidatePorts.Values | Sort-Object port) {
    try {
        $baseUrl = "http://127.0.0.1:$($entry.port)"
        $versionText = Get-HttpText -Uri "$baseUrl/json/version" -RequestTimeoutMs $TimeoutMs
        $targetText = Get-HttpText -Uri "$baseUrl/json/list" -RequestTimeoutMs $TimeoutMs
        $version = ConvertFrom-Json -InputObject $versionText
        # Windows PowerShell 5.1 can emit a top-level JSON array as one
        # non-enumerated pipeline object. Assign first, then enumerate it.
        $parsedTargets = ConvertFrom-Json -InputObject $targetText
        $targets = @($parsedTargets)

        if (-not $version.webSocketDebuggerUrl) {
            continue
        }

        $score = 0
        if ($entry.owners.Count -gt 0) {
            $score += 60
        }

        $targetSummaries = @()
        foreach ($target in $targets) {
            $title = [string]$target.title
            $url = [string]$target.url
            if ($target.type -eq 'page') {
                $score += 5
            }
            if ($title -match '(?i)Codex|ChatGPT|OpenAI' -or $url -match '(?i)Codex|ChatGPT|OpenAI') {
                $score += 20
            }
            $targetSummaries += [pscustomobject]@{
                id = [string]$target.id
                type = [string]$target.type
                title = $title
                url = $url
            }
        }

        $verified.Add([pscustomobject]@{
            endpoint = $baseUrl
            port = [int]$entry.port
            identityScore = $score
            browser = [string]$version.Browser
            protocolVersion = [string]$version.'Protocol-Version'
            sources = @($entry.sources | Sort-Object)
            owners = @($entry.owners)
            targets = $targetSummaries
        })
    }
    catch {
        continue
    }
}

$result = [ordered]@{
    schemaVersion = 1
    status = if ($verified.Count -gt 0) { 'ok' } else { 'not_found' }
    candidates = @($verified | Sort-Object @{ Expression = 'identityScore'; Descending = $true }, port)
}

$result | ConvertTo-Json -Depth 8 -Compress
if ($verified.Count -eq 0) {
    exit 2
}
