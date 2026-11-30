# RFO 02 static branding

`header-motif.jpg` is the unlettered header pattern from slide 2 of the
user-provided `RFO 02.pptx`. It contains no report figures, regional contacts,
changing slide headings or logo. The old `header-brand.jpg` crop is unused;
the renderer must never fetch or embed that reference logo.
Regenerate with `scripts/extract-consolidated-report-assets.ps1` after extracting
the reference JPEGs. The renderer uses the unchanged official UI asset
`/assets/4klogo.png` on every header, cover and closing slide. Report cards,
chart series and workbooks are
generated natively, not captured from the application or the reference slides.

Georgia, Arial and Arial Narrow are installed on the verified Windows authoring
machine. The renderer names these fonts; it does not embed font binaries.
