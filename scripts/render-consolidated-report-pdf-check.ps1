param([Parameter(Mandatory = $true)][string]$ReceiptPath)
$ErrorActionPreference = 'Stop'
$receipt = Get-Content -LiteralPath $ReceiptPath -Raw | ConvertFrom-Json
if (-not $receipt.Pdf -or -not (Test-Path -LiteralPath $receipt.Pdf)) { throw 'Run the native report check with -ExportPdf first.' }
$info = (& pdfinfo $receipt.Pdf) -join "`n"
if ($LASTEXITCODE -ne 0 -or $info -notmatch '(?m)^Pages:\s+(\d+)') { throw 'The PDF could not be inspected.' }
$pageCount = [int]$Matches[1]
if ($pageCount -ne $receipt.Slides) { throw 'PowerPoint/PDF page counts differ.' }
& pdftoppm -png -scale-to-x 1600 -scale-to-y 900 $receipt.Pdf (Join-Path $receipt.Output 'pdf-slide')
if ($LASTEXITCODE -ne 0) { throw 'PDF rendering failed.' }
Add-Type -AssemblyName System.Drawing
$files = @(Get-ChildItem -LiteralPath $receipt.Output -Filter 'pdf-slide-*.png' | Sort-Object Name)
if ($files.Count -ne $pageCount) { throw 'Not all PDF pages were rendered.' }
for ($start = 0; $start -lt $files.Count; $start += 12) {
    $sheet = [System.Drawing.Bitmap]::new(1600, 900)
    $graphics = [System.Drawing.Graphics]::FromImage($sheet)
    try {
        $graphics.Clear([System.Drawing.Color]::Gray)
        for ($i = $start; $i -lt [Math]::Min($start + 12, $files.Count); $i++) {
            $bitmap = [System.Drawing.Bitmap]::FromFile($files[$i].FullName)
            try { $graphics.DrawImage($bitmap, (($i - $start) % 3) * 533, [Math]::Floor(($i - $start) / 3) * 225, 400, 225) }
            finally { $bitmap.Dispose() }
        }
        $sheet.Save((Join-Path $receipt.Output ('pdf-contact-{0:D3}.png' -f $start)), [System.Drawing.Imaging.ImageFormat]::Png)
    } finally { $graphics.Dispose(); $sheet.Dispose() }
}
$result = @{ Pages = $pageCount; Slides = $receipt.Slides; Pdf = $receipt.Pdf; Output = $receipt.Output; SourceSha256 = $receipt.SourceSha256 }
$result | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $receipt.Output 'pdf-receipt.json')
$result | ConvertTo-Json
