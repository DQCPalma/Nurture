# Changelog

## 4.3.1 — Git baseline / Nurture branding
- Imported the complete V4.3.1 code and historical technical docs.
- Changed visible product name and app metadata to Nurture; preserved compatibility identifiers.
- Added Git ignore rules, contributor/agent guide, roadmap, architecture and automated CI.
- Sanitized test fixtures that overlapped with the original pilot's birth details.
- No new claim of clinical validation, actual remote deployment or native release.

Earlier release notes: V41.md, V42.md, V43.md, HOTFIX_V431.md.

## Unreleased — demo + native builds
- Added `demo/` with synthetic-data browser demo builder.
- First Windows installer (unsigned) and Android debug APK built locally; not validated on physical devices. See demo/README.md.

## Unreleased — document import
- New "Importar documentos": local PDF/DOCX/text parsing that proposes profile, growth and calendar updates for review (docs/DOCUMENT_IMPORT.md). No network/AI use; clinical plan never auto-changed.
- GitHub Pages auto-deploy of the synthetic demo on push to main.

## Unreleased — OCR
- Local OCR (tesseract.js 5.1.1, Portuguese) for photos and scanned PDFs in document import. Verified in Chrome via server.py and in the packaged Windows app; Android APK built but not run on a device.
