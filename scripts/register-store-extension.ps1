param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern('^[a-p]{32}$')]
  [string]$ExtensionId
)

# Official Chrome & Edge External Extensions Registry registration
# Once your extension is published on the Chrome Web Store, running this script
# makes Chrome and Edge automatically display the "New extension added - Enable extension"
# popup on next launch (the exact same documented mechanism IDM uses).

$updateUrl = 'https://clients2.google.com/service/update2/crx'
$regPaths = @(
  "HKCU:\Software\Google\Chrome\Extensions\$ExtensionId",
  "HKCU:\Software\Microsoft\Edge\Extensions\$ExtensionId"
)

foreach ($path in $regPaths) {
  New-Item -Path $path -Force | Out-Null
  New-ItemProperty -Path $path -Name 'update_url' -Value $updateUrl -PropertyType String -Force | Out-Null
  Write-Output "Registered auto-prompt in: $path"
}

Write-Output "Done! Restart Chrome or Edge to see the 'Enable Rize Integration' popup."
