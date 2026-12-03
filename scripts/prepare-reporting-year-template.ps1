param(
    [string]$SourcePath = (Join-Path $PSScriptRoot '../../../Testing/Reference/4KIS PPT - Reviewed 2026-12-03.pptx'),
    [string]$DestinationPath = (Join-Path $PSScriptRoot '../public/assets/report-template-4kis-v1.pptx')
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$source = [IO.Path]::GetFullPath($SourcePath)
$destination = [IO.Path]::GetFullPath($DestinationPath)
if ($source -eq $destination) { throw 'The source template must remain unchanged.' }
$before = (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash
$archive = [IO.Compression.ZipFile]::OpenRead($source)
$a = 'http://schemas.openxmlformats.org/drawingml/2006/main'
$p = 'http://schemas.openxmlformats.org/presentationml/2006/main'
$c = 'http://schemas.openxmlformats.org/drawingml/2006/chart'
$removed = { param($name) $name -match '^(docMetadata/|ppt/webextensions/|docProps/thumbnail\.)' }
$known = @{
    1 = @('Subtitle','Text 6'); 4 = @('TextBox 45','TextBox 48','TextBox 51','TextBox 54','TextBox 57','TextBox 60')
    5 = @('TextBox 33','TextBox 37','TextBox 38','TextBox 41','TextBox 42','TextBox 49','TextBox 55')
    6 = @('TextBox 17'); 7 = @('Text 7','Text 10','Text 13','Text 16','TextBox 30')
    8 = @('TextBox 26','TextBox 29','TextBox 32','TextBox 33','TextBox 34','TextBox 35')
    40 = @('Subtitle','Text 8','Text 11','Text 15','Text 18','Text 21'); 41 = @('Subtitle')
    42 = @('TextBox 22'); 43 = @('Text 7','Text 10','Text 13'); 44 = @('Text 7','Text 10','Text 13')
    45 = @('Subtitle','Text 8','Text 11','Text 14','Text 17','Exact classification count','TextBox 40','TextBox 43','TextBox 47','TextBox 50')
    46 = @('Subtitle','Text 8','Text 9','Text 12','Text 15','Exact sex-disaggregated count'); 51 = @('Text 6')
}
function Set-Placeholder($shape, $ns) {
    $texts = @($shape.SelectNodes('.//a:t', $ns))
    if ($texts.Count) { $texts[0].InnerText = '[Value]'; for ($i=1; $i -lt $texts.Count; $i++) { $texts[$i].InnerText = '' } }
}
function Clean-Xml([string]$name, [byte[]]$bytes) {
    [xml]$doc = [Text.Encoding]::UTF8.GetString($bytes)
    $ns = [Xml.XmlNamespaceManager]::new($doc.NameTable)
    $ns.AddNamespace('a',$a); $ns.AddNamespace('p',$p); $ns.AddNamespace('c',$c)
    if ($name -eq '_rels/.rels') {
        $allowed = @('http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument','http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties','http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties')
        foreach ($relation in @($doc.DocumentElement.ChildNodes)) { if ($relation.Type -notin $allowed) { [void]$doc.DocumentElement.RemoveChild($relation) } }
    }
    if ($name -eq '[Content_Types].xml') {
        foreach ($node in @($doc.DocumentElement.ChildNodes)) { if ($node.LocalName -eq 'Override' -and (& $removed $node.PartName.TrimStart('/'))) { [void]$doc.DocumentElement.RemoveChild($node) } }
    }
    if ($name -match '^ppt/slides/slide(\d+)\.xml$') {
        $index = [int]$Matches[1]
        foreach ($shape in @($doc.SelectNodes('//p:sp',$ns))) {
            $label = $shape.SelectSingleNode('p:nvSpPr/p:cNvPr',$ns).GetAttribute('name')
            if ($known[$index] -contains $label) { Set-Placeholder $shape $ns }
        }
        foreach ($cell in @($doc.SelectNodes('//a:tc',$ns))) {
            $text = ($cell.SelectNodes('.//a:t',$ns) | ForEach-Object { $_.InnerText }) -join ''
            if ($text -match '^[\s\u20b1\d,.+%/\-]+$' -and $text -match '\d') { Set-Placeholder $cell $ns }
        }
    }
    if ($name -match '^ppt/notesSlides/[^/]+\.xml$') { foreach ($text in $doc.SelectNodes('//a:t',$ns)) { $text.InnerText = '[Template Notes]' } }
    if ($name -match '^ppt/charts/[^/]+\.xml$') { foreach ($value in $doc.SelectNodes('//c:v',$ns)) { if ($value.InnerText -match '^[+-]?[\d.]+$') { $value.InnerText = '0' } } }
    if ($name -match '(^|/)docProps/core\.xml$') {
        foreach ($node in @($doc.DocumentElement.ChildNodes)) {
            if ($node.LocalName -in @('creator','lastModifiedBy','title','subject','description','keywords')) { $node.InnerText = '4KIS Template' }
        }
    }
    if ($name -match '^xl/worksheets/[^/]+\.xml$') {
        $ns.AddNamespace('x','http://schemas.openxmlformats.org/spreadsheetml/2006/main')
        foreach ($cell in $doc.SelectNodes('//x:c',$ns)) {
            foreach ($formula in @($cell.SelectNodes('x:f',$ns))) { [void]$cell.RemoveChild($formula) }
            if ($cell.GetAttribute('t') -notin @('s','inlineStr','str')) { foreach ($value in $cell.SelectNodes('x:v',$ns)) { $value.InnerText = '0' } }
        }
    }
    return [Text.Encoding]::UTF8.GetBytes($doc.OuterXml)
}
function Copy-CleanArchive($inputArchive, $outputArchive) {
    foreach ($entry in $inputArchive.Entries) {
        if (& $removed $entry.FullName) { continue }
        if ($entry.FullName.EndsWith('/')) { continue }
        $memory = [IO.MemoryStream]::new(); $stream = $entry.Open()
        try { $stream.CopyTo($memory); $bytes = $memory.ToArray() } finally { $stream.Dispose(); $memory.Dispose() }
        if ($entry.FullName.EndsWith('.xml') -or $entry.FullName.EndsWith('.rels')) { $bytes = Clean-Xml $entry.FullName $bytes }
        elseif ($entry.FullName.EndsWith('.xlsx')) {
            $inputMemory = [IO.MemoryStream]::new([byte[]]$bytes)
            $nested = [IO.Compression.ZipArchive]::new($inputMemory,[IO.Compression.ZipArchiveMode]::Read,$true)
            $outputMemory = [IO.MemoryStream]::new()
            $cleaned = [IO.Compression.ZipArchive]::new($outputMemory,[IO.Compression.ZipArchiveMode]::Create,$true)
            try { Copy-CleanArchive $nested $cleaned; $cleaned.Dispose(); $bytes = $outputMemory.ToArray() }
            finally { $nested.Dispose(); $inputMemory.Dispose(); $outputMemory.Dispose() }
        }
        $newEntry = $outputArchive.CreateEntry($entry.FullName,[IO.Compression.CompressionLevel]::Optimal)
        $newEntry.LastWriteTime = [DateTimeOffset]::new(2026,1,1,0,0,0,[TimeSpan]::Zero)
        $out = $newEntry.Open(); try { $out.Write($bytes,0,$bytes.Length) } finally { $out.Dispose() }
    }
}
$file = [IO.File]::Open($destination,[IO.FileMode]::Create,[IO.FileAccess]::Write)
$result = [IO.Compression.ZipArchive]::new($file,[IO.Compression.ZipArchiveMode]::Create,$false)
try { Copy-CleanArchive $archive $result } finally { $result.Dispose(); $archive.Dispose(); $file.Dispose() }
if ((Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash -ne $before) { throw 'The source template changed unexpectedly.' }
[pscustomobject]@{ SourceSha256 = $before; Output = $destination; OutputSha256 = (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash } | ConvertTo-Json
