param([Parameter(Mandatory)][uri]$Url)

$allowedHosts = @('github.com', 'developer.mozilla.org', 'en.wikipedia.org', 'example.com')
if (!$Url.IsAbsoluteUri -or $Url.Scheme -ne 'https' -or !$Url.IsDefaultPort -or
    $Url.UserInfo -or $Url.Host -notin $allowedHosts -or $Url.AbsoluteUri.Length -gt 2048) {
    throw 'Provide an HTTPS URL from GitHub, MDN, English Wikipedia, or example.com.'
}
$normalized = [System.UriBuilder]::new($Url)
$normalized.Fragment = ''
$directory = Join-Path $PSScriptRoot '.local'
New-Item -Path $directory -ItemType Directory -Force | Out-Null
$registry = Join-Path $directory 'links.txt'
$link = $normalized.Uri.AbsoluteUri
if (!(Test-Path -LiteralPath $registry) -or $link -cnotin (Get-Content -LiteralPath $registry)) {
    Add-Content -LiteralPath $registry -Value $link -Encoding UTF8
}
Write-Output $link
