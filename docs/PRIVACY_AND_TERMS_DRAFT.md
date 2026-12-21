# Nurture — Privacy Policy & Terms of Use (DRAFT — PENDING LEGAL REVIEW)

> **Status:** Draft v4.9-draft-1. **Pending independent legal review before public commercial launch.** This document does not constitute a GDPR compliance certification or medical-device declaration.

## 1. Educational & Non-Medical Notice
- Nurture is a personal baby-care logging tool. It is **not a medical device**, does **not detect medical emergencies**, and does not provide medical advice, diagnosis, triage, or feeding prescriptions. Clinical references included in the app are **pending pediatrician review**.
- If a baby seems unwell or in danger, call **112** or **SNS 24 (808 24 24 24 in Portugal)** immediately. Always follow your clinician's guidance and **maintain an independent physical alarm** for newborn feedings.
- **Deployment Scope:** Shared family coordination (migration `0010`) and new Edge Functions are prepared in source and tested locally, but **not deployed in production**.

## 2. Data Storage & Scope
- **Local-only mode:** Works fully offline with no account; data stays in browser IndexedDB on your device.
- **Optional Family Cloud:** Stores only the records you explicitly log or authorize for migration in EU-hosted PostgreSQL (Supabase Free, `eu-west-3`) protected by Row Level Security and strict family isolation.
- **Zero sensitive telemetry:** Baby names, feeding volumes, and health notes are never sent to analytics, crash reporters, push payloads, or external AI providers.

## 3. User Controls & Retention
- **Export:** Full JSON and AES-256-GCM encrypted (`FCVault`) backup export at any time.
- **Access & Data Removal:** Local device wipe, family ownership transfer, confirmed family deletion (owner-only), and cloud access/profile removal (`nurture_remove_my_cloud_access`).
- **Retention & Consent:** Versioned consent (`v4.9-draft-1`) and optional retention preferences stored in `user_privacy_settings`.

## 4. Terms of Use (Draft Summary)
- Private beta access is restricted to authorized testers (`beta_allowlist`, fail-closed).
- Users are responsible for safeguarding credentials and encrypted backup passphrases.
- Core tracking, family sharing, reports, backups, and local intelligence remain free in the current edition; no payment processing is active.
