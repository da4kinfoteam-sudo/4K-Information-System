param(
    [Parameter(Mandatory = $true)][string]$PresentationPath,
    [switch]$ExportPdf,
    [switch]$VerifyEdits
)
$ErrorActionPreference = 'Stop'
$absolutePath = (Resolve-Path -LiteralPath $PresentationPath).Path
$sourceHash = (Get-FileHash -LiteralPath $absolutePath -Algorithm SHA256).Hash
$destination = Join-Path ([System.IO.Path]::GetDirectoryName($absolutePath)) 'rendered'
[System.IO.Directory]::CreateDirectory($destination) | Out-Null
$powerPoint = New-Object -ComObject PowerPoint.Application
$presentation = $null
try {
    # Open this disposable artifact read-only, without a window. Never quit the
    # application: an unrelated user presentation may already be open.
    $presentation = $powerPoint.Presentations.Open($absolutePath, -1, 0, 0)
    $overflow = @()
    $charts = 0
    $tables = 0
    $edits = @{ Text = $false; Table = $false; Chart = $false }
    foreach ($slide in $presentation.Slides) {
        foreach ($shape in $slide.Shapes) {
            if ($shape.HasChart -eq -1) {
                $charts++
                if ($shape.Chart.SeriesCollection().Count -eq 0) { throw 'Native chart has no editable series.' }
                if ($VerifyEdits -and -not $edits.Chart) {
                    $series = $shape.Chart.SeriesCollection(1)
                    [object[]]$originalValues = @($series.Values)
                    if ($originalValues.Count) {
                        [object[]]$changedValues = @($originalValues)
                        $changedValues[0] = [double]$originalValues[0] + 1
                        $series.Values = $changedValues
                        if ([Math]::Abs([double]@($series.Values)[0] - [double]$changedValues[0]) -gt 0.000001) { throw 'Native chart edit was not accepted.' }
                        $series.Values = $originalValues
                        $edits.Chart = $true
                    }
                }
            }
            if ($shape.HasTable -eq -1) {
                $tables++
                if ($VerifyEdits -and -not $edits.Table -and $shape.Table.Rows.Count -gt 1) {
                    $cellText = $shape.Table.Cell(2, 1).Shape.TextFrame.TextRange
                    $oldText = $cellText.Text
                    $cellText.Text = 'Editable table verification'
                    if ($cellText.Text -ne 'Editable table verification') { throw 'Native table edit was not accepted.' }
                    $cellText.Text = $oldText
                    $edits.Table = $true
                }
                for ($row = 1; $row -le $shape.Table.Rows.Count; $row++) {
                    for ($col = 1; $col -le $shape.Table.Columns.Count; $col++) {
                        $cell = $shape.Table.Cell($row, $col).Shape
                        $frame = $cell.TextFrame2
                        if ($frame.HasText -eq -1 -and $frame.TextRange.BoundHeight -gt ($cell.Height - $frame.MarginTop - $frame.MarginBottom + 1.5)) {
                            $overflow += @{ Slide = $slide.SlideIndex; Row = $row; Column = $col; BoundHeight = $frame.TextRange.BoundHeight; AvailableHeight = $cell.Height - $frame.MarginTop - $frame.MarginBottom; Text = $frame.TextRange.Text }
                        }
                    }
                }
            }
            elseif ($shape.HasTextFrame -eq -1 -and $shape.TextFrame2.HasText -eq -1) {
                $frame = $shape.TextFrame2
                if ($VerifyEdits -and -not $edits.Text) {
                    $oldText = $frame.TextRange.Text
                    $frame.TextRange.Text = 'Editable text verification'
                    if ($frame.TextRange.Text -ne 'Editable text verification') { throw 'Native text edit was not accepted.' }
                    $frame.TextRange.Text = $oldText
                    $edits.Text = $true
                }
                if ($frame.TextRange.BoundHeight -gt ($shape.Height - $frame.MarginTop - $frame.MarginBottom + 1.5)) {
                    $overflow += @{ Slide = $slide.SlideIndex; Shape = $shape.Name; Text = $frame.TextRange.Text; BoundHeight = $frame.TextRange.BoundHeight; AvailableHeight = $shape.Height - $frame.MarginTop - $frame.MarginBottom }
                }
                if ($shape.Name -match '^FIELD (?:(?:obl|disb)_(?:target|accomplishment)|var_(?:obligation|disbursement))$' -and $frame.TextRange.BoundWidth -gt ($shape.Width - $frame.MarginLeft - $frame.MarginRight + 1.5)) {
                    $overflow += @{ Slide = $slide.SlideIndex; Shape = $shape.Name; Text = $frame.TextRange.Text; BoundWidth = $frame.TextRange.BoundWidth; AvailableWidth = $shape.Width - $frame.MarginLeft - $frame.MarginRight }
                }
            }
        }
        $slide.Export((Join-Path $destination ('slide-{0:D3}.png' -f $slide.SlideIndex)), 'PNG', 1600, 900)
    }
    Add-Type -AssemblyName System.Drawing
    $files = @(Get-ChildItem -LiteralPath $destination -Filter 'slide-*.png' | Sort-Object Name)
    for ($start = 0; $start -lt $files.Count; $start += 12) {
        $sheet = [System.Drawing.Bitmap]::new(1600, 900)
        $graphics = [System.Drawing.Graphics]::FromImage($sheet)
        try {
            $graphics.Clear([System.Drawing.Color]::Gray)
            for ($i = $start; $i -lt [Math]::Min($start + 12, $files.Count); $i++) {
                $image = [System.Drawing.Bitmap]::FromFile($files[$i].FullName)
                try { $graphics.DrawImage($image, (($i - $start) % 3) * 533, [Math]::Floor(($i - $start) / 3) * 225, 400, 225) }
                finally { $image.Dispose() }
            }
            $sheet.Save((Join-Path $destination ('contact-{0:D3}.png' -f $start)), [System.Drawing.Imaging.ImageFormat]::Png)
        }
        finally { $graphics.Dispose(); $sheet.Dispose() }
    }
    $pdfPath = $null
    if ($ExportPdf) {
        $pdfPath = Join-Path $destination 'native-report.pdf'
        $presentation.SaveCopyAs($pdfPath, 32)
    }
    if ($tables -eq 0) { $edits.Table = $null }
    if ($charts -eq 0) { $edits.Chart = $null }
    if ($VerifyEdits -and ($edits.Values -contains $false)) { throw 'A required native edit check was not exercised.' }
    if ((Get-FileHash -LiteralPath $absolutePath -Algorithm SHA256).Hash -ne $sourceHash) { throw 'The source presentation was unexpectedly modified.' }
    $receipt = @{ Source = $absolutePath; SourceSha256 = $sourceHash; Slides = $presentation.Slides.Count; NativeCharts = $charts; NativeTables = $tables; TextOverflows = @($overflow); Output = $destination; Pdf = $pdfPath; NativeEditChecks = $edits }
    $receipt | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $destination 'native-receipt.json')
    $receipt | ConvertTo-Json -Depth 6
}
finally {
    if ($presentation) { $presentation.Close() }
    if ($presentation) { [System.Runtime.InteropServices.Marshal]::ReleaseComObject($presentation) | Out-Null }
    [System.Runtime.InteropServices.Marshal]::ReleaseComObject($powerPoint) | Out-Null
}
