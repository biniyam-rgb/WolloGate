# WolloGate — Phase 1 Architecture & Requirements Specification (v1.2 — Version 1 Simplified Checkpoint System)

**Date:** December 20, 2026  
**Project:** Wollo University Campus Access & Personal Computer Management System  
**Baseline:** `WolloGate Specification v1.0` + Confirmed Version 1 Simplification (**Manual Checkpoint Selection; Device Auth Deferred to Version 2**)

---

## 1. Summary of Confirmed Version 1 Architecture Decisions

1. **Dual Access Model (One Centralized Backend & Database):**
   - **System Administrators & IT Officers** log in individually via **Laravel Sanctum stateful SPA authentication** (session cookies + CSRF protection), with one primary role per user (`users.role_id`).
   - **Security Officers** do **not** have individual logins, accounts, or personal dashboards. Instead, each campus gate uses a **shared checkpoint interface** (`/checkpoint`) without individual officer login.
2. **Version 1 Manual Checkpoint Selection:**
   - System Administrators manage physical campus checkpoints (`Main Gate`, `North Gate`, `South Gate`, etc.): create, edit, activate, and deactivate.
   - When opening `/checkpoint`, the Security Officer **must select the active checkpoint** they are working at before verifying any student.
   - Every lookup, recent scan list, and entry decision submits the selected `checkpoint_id`, and the backend validates that the selected checkpoint exists and `is_active = true`.
   - Selecting a checkpoint is an operational workflow selection and does **not** prove physical computer identity; device registration, enrollment codes, automatic device authentication, and device assignment/replacement management are intentionally deferred to **Version 2**.
3. **Preserved Business Rules from v1.0:**
   - Three conceptual system roles remain: **System Administrator**, **IT Officer**, and **Security Officer**.
   - Single centralized Laravel 13 REST API + MySQL 8 database (`Africa/Addis_Ababa` timezone).
   - Student entry verification is **ENTRY ONLY** (no student EXIT verification).
   - Unauthorized or unrecognized students cannot bypass authorization rules (`Allow Entry` is blocked).
   - Historical records remain preserved even if a checkpoint is later deactivated.
   - Computer serial number uniqueness is enforced **only among active registrations**; deactivated computers may be re-registered later while preserving all prior registration and movement history.

---

## 2. System Architecture

```text
+------------------------------------------+      +---------------------------------------------+
|  System Admin & IT Officer Browsers      |      |  Checkpoint Gate Browser (Shared Terminal)  |
|  (Office & Registration Desks)           |      |  Officer manually selects Main/North/South  |
|                                          |      |                                             |
|  Auth: Individual Login                  |      |  Auth: None (Shared Checkpoint UI)          |
|        (Sanctum Session Cookie + CSRF)   |      |        Selects active checkpoint_id         |
+--------------------+---------------------+      +----------------------+----------------------+
                     |                                                   |
                     v                                                   v
      [auth:sanctum + active user + role]                 [Required active checkpoint_id check]
                     |                                                   |
                     v                                                   v
+-----------------------------------------------------------------------------------------------+
|                            Centralized Laravel 13 REST API                                    |
|                                                                                               |
|  - Staff endpoints: Admin & IT Officer tools    - Checkpoint endpoints: Gate lookup & entry   |
|  - Role/permission middleware                   - Validates selected checkpoint is active     |
|  - Immediate session revocation on deactivate   - Keeps historical records if gate inactive   |
+-----------------------------------------------+-----------------------------------------------+
                                                |
                                                v
                                   [ Centralized MySQL 8 DB ]
                                   [   + Database Queue     ]
                                   [   + Private Photos     ]
```

### Key Technical Concepts (Plain-English Guide)
- **Separated Staff Auth vs. Shared Gate Interface:**
  - Staff routes use `auth:sanctum` + `active.staff` + `permission:...` checks.
  - Shared checkpoint endpoints (`/api/checkpoint/*`) do **not** require a Security Officer login or device credential in Version 1, and never grant access to Staff/Admin management endpoints.
- **Required Active Checkpoint Validation:** Every lookup, entry decision, and recent list call requires an active `checkpoint_id` selected on `/checkpoint`. Deactivated checkpoints cannot be used for new verifications, while historical records stay preserved.
- **Version 2 Deferral:** Automatic computer credentials, one-time enrollment codes, and device replacement management are intentionally excluded from Version 1 and reserved for Version 2.
- **Private Photo Protection:** Student and staff photos stay in private backend storage (`storage/app/private`) and are streamed only through staff endpoints or the shared checkpoint verification photo stream.

---

## 3. Roles & Updated Access Matrix

| Capability | System Administrator | IT Officer | Shared Checkpoint Interface (Security Officer) |
|---|---|---|---|
| Authentication | Individual login | Individual login | Manual checkpoint selection (no officer login) |
| Dashboard | Full admin dashboard | IT operational dashboard | **None** (stays on shared gate verification screen) |
| Staff account management | Yes | No | No |
| Checkpoint management (create, edit, activate, deactivate) | Yes | No | No |
| Student Excel import & reconciliation | Yes | Authorized / if assigned | No |
| Student record management | Yes | Authorized management | No (lookup by scan/ID only) |
| Computer registration / update / deactivate | Yes | Yes | No |
| Student campus entry verification | Yes (oversight/manual) | No | **Yes** (primary gate workflow, ENTRY ONLY) |
| Computer exit & return verification | Yes (oversight) | **Yes** (checked by IT Officer) | No |
| Visitor check-in & checkout | Deferred | No | No (skipped in current scope) |
| Reports & Excel/PDF exports | All reports | Registration reports | No |
| Audit logs & system settings | Yes | Own audit logs (if permitted) | No |

---

## 4. Core Version 1 Workflows

### 4.1 Checkpoint Management (System Administrator)
1. Admin opens **Checkpoints** (`/checkpoints`) to create, edit, search/filter, activate, and deactivate campus checkpoints (`Main Gate`, `North Gate`, `South Gate`).
2. Checkpoints are never hard-deleted; deactivated checkpoints disappear from the active checkpoint selector on `/checkpoint` while keeping all historical entry records intact.
3. Device registration, enrollment codes, credential rotation, and device replacement are excluded in Version 1.

### 4.2 Shared Checkpoint Scanning Workflow (Student Entry Only)
1. **Checkpoint Selection Required:** When opening `/checkpoint`, the Security Officer must first select the active checkpoint they are working at (and can switch checkpoints at any time).
2. **Barcode Scan or Manual Search:**
   - **Primary (`method = 'barcode'`):** Security Officer scans the student's existing university ID barcode.
   - **Fallback (`method = 'manual_search'`):** If the barcode cannot be read, the officer searches manually by university ID number using the exact same backend authorization checks.
3. **Display & Authorization Check:** Laravel validates that the selected checkpoint is active, looks up the student, streams their photo, and checks entry eligibility (`!is_temporary` and `allows_campus_entry`).
4. **Two-Button Entry Decision:** Security Officer chooses **Allow Entry** (`result = 'entry_allowed'`, blocked by backend and UI if unauthorized/unrecognized) or **Reject Entry** (`result = 'entry_denied'`).
5. **Immutable Entry Record (No Student Exit Verification):** WolloGate Version 1 handles **student entry verification only** (`verification_type = 'student'`, `direction = 'entry'`). Every decision saves the student reference (if found), selected `checkpoint_id`, `verified_at`, `method`, and decision (`officer_id = null`).
6. **Post-Decision Auto-Reset (4–5 Seconds):** Confirmation appears on the same screen and resets automatically for the next student.

---

## 5. Version 1 Database Design Summary

1. **`checkpoints`:** `id`, `code` (unique), `name`, `location`, `type`, `is_active` (indexed), `notes`, `deactivated_at`, `timestamps`.
2. **`student_verifications`:** `student_id` (nullable FK), `scanned_value`, `extracted_student_number`, `verification_type = 'student'`, `direction = 'entry'`, `checkpoint_id` (FK -> `checkpoints`, `restrictOnDelete`), `officer_id` (nullable), `verified_at`, `result`, `method`, `denial_or_warning_reason`, `notes`.
3. **Version 2 Deferred Tables (`checkpoint_devices`, `checkpoint_device_assignments`):** Removed for Version 1 to keep the schema strictly aligned with Version 1 manual checkpoint selection.

---

## 6. REST API Separation

### Staff-Authenticated Endpoints (`auth:sanctum` — Admin & IT Officer only)
- **Auth:** `GET /sanctum/csrf-cookie`, `POST /api/login`, `POST /api/logout`, `GET /api/user`, `POST /api/password/change`
- **Admin Checkpoints:** `GET/POST/PUT /api/checkpoints`, `PATCH /api/checkpoints/{checkpoint}/deactivate|reactivate`
- **Admin Staff Management:** `/api/users`
- **Admin/IT Records & Imports:** `/api/students`, `/api/staff-members`, `/api/imports/students`, `/api/reconciliation/*`

### Shared Checkpoint Endpoints (No Staff Login; Requires Active `checkpoint_id`)
- **Active Checkpoint List:** `GET /api/checkpoint/options`
- **Student Verification (Entry Only):** `POST /api/checkpoint/student-verifications/lookup`, `POST /api/checkpoint/student-verifications`, `GET /api/checkpoint/student-verifications/recent?checkpoint_id=...`
- **Protected Student Photo Stream:** `GET /api/checkpoint/students/{student}/photo`

---

## 7. Phase Roadmap (Version 1 & Future Version 2)

1. **Completed Foundation:** Roles/permissions, Sanctum Staff auth, Staff management, Checkpoints CRUD, Students/Staff Owners, Excel `.xlsx` import & reconciliation, and V1 Simplified Shared Checkpoint verification (manual active-checkpoint selection, barcode/manual lookup, entry-only allow/reject recording).
2. **Computer Registration & Verification (IT Officer / Admin):** Personal computer registration, active-only serial uniqueness, and IT Officer computer exit/return verification (`/computers`), keeping Visitor management deferred for later.
3. **Version 2 (Future Security Enhancement):** Re-introduce registered checkpoint computers, one-time enrollment codes, and automatic `X-Device-Token` backend resolution so physical gate terminals authenticate automatically.
