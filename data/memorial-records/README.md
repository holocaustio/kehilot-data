# Memorial records (not Yizkor books)

Research copies of memorial books and community records that are not Yizkor books:
German city memorial books (Gedenkbücher), the Westphalia-Lippe regional handbook,
Leo Baeck Institute community histories, cemetery and deportation lists, and a few
Italian, French and Dutch community books. For research only; yadkehilot.com does
not serve these files. It lists the records in /library and links to the publisher.

- `manifest.json`: every record, and how to fetch it (archive.org item, direct file
  URL, or a page to scan for the PDF link).
- `<id>/source.json`: what was fetched, from where, when, and the rights note.
- `<id>/ocr.txt`: archive.org OCR, or the PDF's text layer (`pdftotext -layout`).
- `<id>/source.pdf`: the scan or publisher PDF. **Not committed** (`*.pdf` is gitignored).
- `candidates.json`: open archive.org texts found by `--discover`, to review.

Fetch or refresh (resumable) from a kehilot checkout next to this repo:

    node scripts/download-memorial-records.mjs            # all records
    node scripts/download-memorial-records.mjs --discover # look for more on archive.org
    node scripts/download-memorial-records.mjs --only bamberg-gedenkbuch,kassel-namen-und-schicksale

Text from PDFs needs poppler (`brew install poppler`).
