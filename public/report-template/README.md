# RFO 02 static branding

`header-brand.jpg` and `header-motif.jpg` are static crops of the logo and
unlettered header pattern from slide 2 of the user-provided `RFO 02.pptx`.
They contain no report figures, regional contacts, or changing slide headings.
Regenerate with `scripts/extract-consolidated-report-assets.ps1` after extracting
the reference JPEGs. The renderer uses the existing `/assets/4klogo.png` on
cover/closing slides. All report text, tables, chart series and workbooks are
generated natively, not captured from the application or the reference slides.

Georgia, Arial and Arial Narrow are installed on the verified Windows authoring
machine. The renderer names these fonts; it does not embed font binaries.
