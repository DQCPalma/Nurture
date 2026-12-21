# Nurture V7.0 — GDPR, Privacy & EU MDR Legal Review Checklist (Draft)

> **Disclaimer:** This document is a pre-launch engineering checklist for qualified legal/regulatory review. It is **not** a legal opinion, GDPR certification, or EU MDR compliance declaration.

## 1. GDPR / Portugal (CNPD) & EU Data Protection Checklist
- [x] **Data Minimization & Local-First:** Core logging, intelligence, and rules-based companion run 100% offline in browser/device storage without mandatory cloud transmission.
- [x] **Encryption in Transit & Backup:** HTTPS/TLS for Supabase API; AES-256-GCM (PBKDF2-SHA256, 600k iterations) for portable `.fcbackup` / `.vault.csv` exports.
- [x] **Strict Multi-Tenant Isolation:** PostgreSQL Row-Level Security (RLS) + RPC-only writes (`0001`–`0009`) isolate every family.
- [x] **Zero External AI Transmission:** No baby or caregiver data is sent to external LLM/AI APIs.
- [x] **Data Subject Rights:** Portable encrypted export implemented; access revocation implemented; full cloud account deletion ready in migration `0010` (pending production security approval).
- [ ] **Legal Review Required:** Finalize Data Controller identity, DPO contact (if applicable), retention schedule, and Supabase EU-region DPA (`eu-west-3` Paris).

## 2. EU MDR (2017/745) Medical-Device Boundary Checklist
- [x] **Non-Diagnostic Positioning:** Nurture is a caregiver logging and informational wellness tool. It never diagnoses conditions, prescribes treatments, calculates medication doses, or replaces pediatric advice.
- [x] **Independent Alarm Warning:** Feeding reminders carry explicit disclaimers that caregivers must maintain an independent alarm for critical care schedules.
- [x] **Traceable Clinical References:** WHO 2006 growth curves, DGS Portugal PNSIJ, NHS Safe Sleep, and CDC 2022 milestones are cited with source, jurisdiction, age range, and review date.
- [ ] **Legal Review Required:** Confirm final store copy and in-app disclaimers remain strictly outside Class I/IIa SaMD classification.

## 3. Privacy Policy & Terms of Service (Draft Summary)
- **Data Collected:** Caregiver email/account ID (when cloud sync is enabled) and caregiver-entered baby care logs, growth measurements, appointments, and observations.
- **No Selling / No Ads / No Third-Party AI:** Zero ad trackers, zero data brokers, zero external AI training on family data.
- **User Responsibility:** Caregivers remain responsible for clinical decisions and safeguarding their encrypted backup password.
