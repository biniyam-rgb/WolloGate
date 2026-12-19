# WolloGate — Updated Phase 1 Architecture & Requirements Specification (v1.1)

**Date:** December 19, 2026  
**Project:** Wollo University Campus Access & Personal Computer Management System  
**Baseline:** `WolloGate Specification v1.0` + Confirmed Decisions + **Security Checkpoint Interface & Device Identification Update**

---

## 1. Summary of Confirmed Architecture Decisions

1. **Dual Access Model (One Centralized Backend & Database):**
   - **System Administrators & IT Officers** log in individually via **Laravel Sanctum stateful SPA authentication** (session cookies + CSRF protection), with one primary role per user (`users.role_id`).
   - **Security Officers** do **not** have individual logins, accounts, or personal dashboards. Instead, each campus gate operates a **permanently open, shared checkpoint interface** on a dedicated checkpoint computer with a barcode scanner.
2. **Checkpoint Device Identification:**
   - Every checkpoint computer is registered in WolloGate (e.g., `DEVICE-001` -> `Main Gate`, `DEVICE-002` -> `North Gate`, `DEVICE-003` -> `South Gate`).
   - Each registered device receives a unique device code and a high-entropy authentication credential (stored **only as a cryptographic hash** in MySQL).
   - The backend identifies the checkpoint **automatically** from the validated device credential and **never trusts** a `checkpoint_id` submitted by the browser.
3. **Preserved Business Rules from v1.0:**
   - Three conceptual system roles remain: **System Administrator**, **IT Officer**, and **Security Officer**.
   - Single centralized Laravel 13 REST API + MySQL 8 database (`Africa/Addis_Ababa` timezone).
   - Student email is optional during general student import, and **required** when registering a student's personal computer (so exit notification emails always have a valid recipient).
   - Computer serial number uniqueness is enforced **only among active registrations**; deactivated computers may be re-registered later while preserving all prior registration and movement history.
   - Academic restrictions and computer movement rules remain independent.

---

## 2. System Architecture

```text
+------------------------------------------+      +---------------------------------------------+
|  System Admin & IT Officer Browsers      |      |  Checkpoint Computers (Dedicated Terminals) |
|  (Office & Registration Desks)           |      |  DEVICE-001 (Main), DEVICE-002 (North)...   |
|                                          |      |                                             |
|  Auth: Individual Login                  |      |  Auth: Registered Device Credential         |
|        (Sanctum Session Cookie + CSRF)   |      |        (Permanently open shared terminal)   |
+--------------------+---------------------+      +----------------------+----------------------+
                     |                                                   |
                     v                                                   v
      [auth:sanctum + active user + role]                 [auth.device: valid & active device]
                     |                                                   |
                     v                                                   v
+-----------------------------------------------------------------------------------------------+
|                            Centralized Laravel 13 REST API                                    |
|                                                                                               |
|  - Staff endpoints: Admin & IT Officer tools    - Checkpoint endpoints: Gate operations only  |
|  - Role/permission middleware                   - Server-side checkpoint lookup from device   |
|  - Immediate session revocation on deactivate   - Rejects unregistered / deactivated devices  |
+-----------------------------------------------+-----------------------------------------------+
                                                |
                                                v
                                   [ Centralized MySQL 8 DB ]
                                   [   + Database Queue     ]
                                   [   + Private Photos     ]
```

### Key Technical Concepts (Plain-English Guide)
- **Two Separate Auth Gatekeepers (Middleware):**
  - Staff routes use `auth:sanctum` + `active.user` + `permission:...` checks.
  - Shared checkpoint routes use `auth.device` middleware, which hashes the incoming device credential (`X-Device-Token` / Bearer token), verifies the device is registered and `is_active = true`, verifies its assigned checkpoint is `is_active = true`, and injects `$checkpointDevice` and `$checkpoint` on the server.
- **Zero-Trust Checkpoint Resolution:** Even if someone alters browser requests using DevTools, the backend ignores any client-supplied `checkpoint_id` and records the checkpoint linked to the validated device token.
- **Credential Hashing (`token_hash`):** Just like passwords, raw device tokens are never saved in the database. The raw secret is shown **once** to the System Administrator when registering or rotating a device; the database stores only its SHA-256 hash.
- **Private Photo Protection:** Student and staff photos stay in private backend storage (`storage/app/private`) and are streamed only through authorized endpoints (staff login OR active registered checkpoint device during an active lookup).

---

## 3. Roles & Updated Access Matrix

| Capability | System Administrator | IT Officer | Shared Checkpoint Interface (Security Officer) |
|---|---|---|---|
| Authentication | Individual login | Individual login | Registered device credential (no officer login) |
| Dashboard | Full admin dashboard | IT operational dashboard | **None** (stays on permanently open gate scanner screen) |
| Staff account management | Yes | No | No |
| Checkpoint & device management | Yes | No | No |
| Student Excel import & reconciliation | Yes | Authorized / if assigned | No |
| Student record management | Yes | Authorized management | No (lookup by scan/ID only) |
| Computer registration / update / deactivate | Yes | Yes | No |
| Student campus entry verification | Yes (oversight/manual) | No | **Yes** (primary gate workflow) |
| Computer exit & return verification | Yes (oversight/manual) | No | **Yes** (primary gate workflow) |
| Visitor check-in & checkout | Yes | No | **Yes** (via gate terminal) |
| Reports & Excel/PDF exports | All reports | Registration reports | No |
| Audit logs & system settings | Yes | Own audit logs (if permitted) | No |

---

## 4. Updated Core Workflows

### 4.1 Checkpoint Device Registration & Pairing (System Administrator)
1. Each checkpoint has **one active registered computer** (one screen and one barcode scanner).
2. Admin creates or verifies checkpoints (`Main Gate`, `North Gate`, `South Gate`).
3. Admin registers a checkpoint device (e.g., `DEVICE-001` assigned to `Main Gate`). If a checkpoint already has an active device, the existing device must be deactivated or reassigned first.
4. Backend generates a secure random credential, stores `token_hash`, and returns the plain credential **once**.
5. An Admin/IT technician pairs the dedicated checkpoint computer once via `/checkpoint/setup` (or pre-configured environment token). Security Officers never enter device credentials or log in individually.
6. The gate computer remains permanently open at `/checkpoint`, displaying `Main Gate (DEVICE-001)` with no credential prompt or unpair control exposed to Security Officers.
7. If a device is lost, replaced, or reassigned, the Admin deactivates it or rotates its credential — immediately invalidating the old credential on the next request.

### 4.2 Shared Checkpoint Scanning Workflow (Student Entry Only)
1. **Single Screen & Ready State:** Each checkpoint uses only **one** screen (no separate student-facing display and no individual Security Officer login or dashboard). The barcode input remains focused and ready for scanning.
2. **Barcode Scan or Manual Search:**
   - **Primary (`method = 'barcode'`):** Security Officer scans the student's existing university ID barcode.
   - **Fallback (`method = 'manual_search'`):** If the barcode cannot be read, the officer searches manually by university ID number using the exact same backend authorization checks.
3. **Display & Officer Review:** Laravel validates the device credential -> resolves `checkpoint_id` & `checkpoint_device_id` server-side -> retrieves the student's details, official photo, and academic eligibility status automatically on the same screen.
4. **Two-Button Entry Decision:** Security Officer makes the final entry decision using two buttons:
   - **Allow Entry** -> records successful entry (`result = 'entry_allowed'`).
   - **Reject Entry** -> records rejected entry (`result = 'entry_denied'`, with optional rejection note).
5. **Immutable Entry Record (No Student Exit Verification):** WolloGate handles **student entry verification only** (`verification_type = 'student'`, `direction = 'entry'`). Every decision saves the student reference (if found), `checkpoint_id`, `checkpoint_device_id`, `verified_at`, identification `method` (`barcode` or `manual_search`), and decision (`officer_id = null`).
6. **Post-Decision Auto-Reset (4–5 Seconds):** The same screen displays a clear green success or red rejection confirmation message, then automatically resets after ~4–5 seconds to the scanning-ready state for the next student.

### 4.3 Shared Checkpoint Workflow (Computer Exit & Return)
1. Security Officer scans or searches the laptop serial number on the open checkpoint terminal.
2. Laravel validates the device -> resolves `checkpoint_id` & `checkpoint_device_id` -> retrieves the active computer record, owner details, and protected owner photo automatically.
3. Officer visually compares the physical serial number and carrier against the owner photo.
4. Officer submits **Record Exit** or **Record Return** (`verified`, `serial_mismatch`, `not_registered`, `manual_review`, etc.).
5. Backend stores `computer_movements` with `computer_id`, `checkpoint_id`, `checkpoint_device_id`, `verification_type = 'computer'`, `direction` (`exit` or `return`), `movement_time`, and `verification_result` (`officer_id = null`).
6. On a valid exit, Laravel queues an informational email to the owner (without blocking the exit record if email delivery fails).

### 4.4 Shared Checkpoint Workflow (Visitors)
1. Security Officer opens the Visitor tab on the shared checkpoint screen to check visitors in and out.
2. Laravel automatically records `check_in_checkpoint_id` / `check_in_device_id` and `check_out_checkpoint_id` / `check_out_device_id` from the authenticated device credential (`officer_id` nullable).

---

## 5. Impact on Phase 2 Database Design (Pending Implementation)

When Phase 2 is updated and approved, the schema changes from the earlier officer-login draft are:

1. **Add `checkpoint_devices`:**
   - `id`, `device_code` (unique, e.g. `DEVICE-001`), `name`, `checkpoint_id` (FK -> `checkpoints`, `restrictOnDelete`), `token_hash` (unique 64-char hash), `is_active` (indexed), `last_seen_at`, `registered_by` (FK -> `users`), `deactivated_by` (nullable FK -> `users`), `deactivated_at`, `notes`, `timestamps`.
2. **Remove `checkpoint_user`:**
   - Replaced by `checkpoint_devices` because checkpoints are bound to registered gate computers rather than individual Security Officer accounts.
3. **Update `student_verifications`:**
   - Add `checkpoint_device_id` (nullable FK -> `checkpoint_devices`, `restrictOnDelete`), `verification_type` (default `'student'`), `direction` (default `'entry'`).
   - Change `officer_id` to **nullable** (null for shared checkpoint device verifications; populated only if an Admin records an exceptional verification).
4. **Update `computer_movements`:**
   - Add `checkpoint_device_id` (nullable FK -> `checkpoint_devices`, `restrictOnDelete`) and `verification_type` (default `'computer'`).
   - Change `officer_id` to **nullable**.
5. **Update `visitor_visits`:**
   - Add `check_in_device_id` and `check_out_device_id` (nullable FKs -> `checkpoint_devices`, `restrictOnDelete`).
   - Change `check_in_officer_id` and `check_out_officer_id` to **nullable**.
6. **Update `audit_logs`:**
   - Add `checkpoint_device_id` (nullable FK -> `checkpoint_devices`, `nullOnDelete`) alongside `user_id` and `checkpoint_id`.
7. **Keep Role & Seed Structure Consistent:**
   - Keep `roles` (`System Administrator`, `IT Officer`, `Security Officer`) so all 3 system roles remain defined, while only `admin` and `it_officer` accounts log in interactively.

---

## 6. Updated REST API Separation

### Staff-Authenticated Endpoints (`auth:sanctum` — Admin & IT Officer only)
- **Auth:** `GET /sanctum/csrf-cookie`, `POST /api/login`, `POST /api/logout`, `GET /api/user`, `POST /api/password/change`
- **Admin Checkpoints & Devices:** `/api/checkpoints`, `/api/checkpoint-devices` (register, assign/reassign checkpoint, rotate credential, deactivate/reactivate)
- **Admin Staff Management:** `/api/users` (Admin & IT Officer accounts, deactivate & revoke sessions)
- **Admin/IT Records & Imports:** `/api/students`, `/api/staff-members`, `/api/imports/students`, `/api/reconciliation/*`, `/api/computers/*`
- **Admin Monitoring:** `/api/dashboard`, `/api/reports/*`, `/api/audit-logs`, `/api/notifications`, `/api/settings`

### Checkpoint Device-Authenticated Endpoints (`auth.device` — Shared Gate Interface only)
- **Device Identity/Status:** `GET /api/checkpoint/status` (returns assigned checkpoint name/code and device status; returns `401/403` if deactivated)
- **Student Verification (Entry Only):** `POST /api/checkpoint/student-verifications/lookup` (`query`, `method`: `barcode` | `manual_search`), `POST /api/checkpoint/student-verifications` (`decision`: `allow` | `reject`, `method`: `barcode` | `manual_search`)
- **Computer Exit/Return:** `POST /api/checkpoint/computer-movements/lookup`, `POST /api/checkpoint/computer-movements/exit`, `POST /api/checkpoint/computer-movements/return`
- **Protected Owner/Student Photo Stream (Device-Scoped):** `GET /api/checkpoint/photos/{type}/{id}` (only served for verified lookup contexts)
- **Visitors (Gate):** `GET /api/checkpoint/visitors/active`, `POST /api/checkpoint/visitors/check-in`, `POST /api/checkpoint/visitors/{visit}/check-out`

*(Device tokens are strictly rejected on all staff/admin/IT routes.)*

---

## 7. Updated Phase Roadmap (From Here Forward)

1. **Phase 1 (Updated Docs):** Review & approve this updated Phase 1 architecture (`v1.1`). *(Current step)*
2. **Phase 2 (Database & Core Structure):** Refactor existing migrations/models/seeders/tests to add `checkpoint_devices`, replace `checkpoint_user`, and make verification/movement/visitor officer references nullable with device tracking.
3. **Phase 3 (Staff Auth, Roles & Checkpoint Device Auth):** Implement Sanctum login/roles for Admin & IT Officers + `auth.device` middleware, device registration/rotation/deactivation, and separated frontend shells (Staff Auth vs. Shared Checkpoint Terminal).
4. **Phase 4 (Checkpoints & Device Management UI):** Admin UI for checkpoints, device pairing/rotation/deactivation, and locked-down Shared Checkpoint Terminal status bar.
5. **Phases 5–13:** Student/Staff & Excel Import -> Shared Barcode Entry Verification -> Visitor Check-In/Out -> IT Officer Computer Registration -> Computer Exit/Return Verification -> Queued Owner Exit Emails -> Admin/IT Dashboards, Reports & Audit Logs -> Full Testing -> University Pilot.
