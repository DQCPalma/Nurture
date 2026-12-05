# Tests executed V4.2
- `node test_v42.cjs`: PASS (encryption/decryption roundtrip; salt/IV randomness; wrong password; tampering; format and password validation).
- `python test_v42.py`: PASS (own-session isolation, revoke other session, protect current session; SQLite backup/restore to new file, invalidated sessions/devices/invites, invalid source/destination rejection).
- `python test_v41.py`, `python test_v2.py`: PASS (loopback API, mock push; no real TLS/FCM/APNs).
- `node test_merge.cjs`, `node test_intelligence.cjs`, `node test_v4.cjs`: PASS.
- JS syntax checks: native Windows bridge and V4.2 client scripts; no native execution.
- Chromium: direct file URL blocked by environment. Rendered HTML with simulated localStorage; dashboard, Settings and encrypted backup modal opened; no JS exceptions. Browser cryptography / actual download / persistence and integrated native transport not tested. Crypto motor tested with Node Web Crypto instead.
