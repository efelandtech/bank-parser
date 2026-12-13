# Changelog

This file follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0]

### Added

- Common output format (`schemaVersion` 1.0) and JSON Schema.
- Readers: CSV (UTF-8, UTF-16, Windows-1254), XLSX, HTML ".xls", PDF (including encrypted).
- Generic parsers: `generic-table` (CSV/XLSX/HTML) and `generic-pdf`.
- Bank detection for 22 banks, by IBAN and keywords.
- Credit card summary, installments, deterministic transaction ids, running balance check.
- `bank-parser` CLI: parsing, `inspect`, `banks`.
