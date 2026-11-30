param(
    [string]$SourceDirectory = (Join-Path $env:TEMP '4kis-consolidated-ppt-review')
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$destination = Join-Path $PSScriptRoot '../public/report-template'
[System.IO.Directory]::CreateDirectory($destination) | Out-Null
$source = [System.Drawing.Bitmap]::FromFile((Join-Path $SourceDirectory 'image2.jpg'))
try {
    # Static artwork only: neither crop contains report headings, figures or contacts.
    $crops = @(
        @{ Name = 'header-motif.jpg'; X = 950; Y = 0; Width = 1096; Height = 114 },
        @{ Name = 'header-brand.jpg'; X = 0; Y = 0; Width = 115; Height = 114 }
    )
    foreach ($crop in $crops) {
        $rectangle = [System.Drawing.Rectangle]::new($crop.X, $crop.Y, $crop.Width, $crop.Height)
        $bitmap = $source.Clone($rectangle, $source.PixelFormat)
        try { $bitmap.Save((Join-Path $destination $crop.Name), [System.Drawing.Imaging.ImageFormat]::Jpeg) }
        finally { $bitmap.Dispose() }
    }
}
finally { $source.Dispose() }
