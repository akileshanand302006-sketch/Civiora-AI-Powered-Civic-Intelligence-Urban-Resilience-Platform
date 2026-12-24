# Civiora Security Architecture, Production Deployment & Rollback Runbook

## 1. Service Ownership Matrix
| Responsibility | Authoritative Service | Storage / Transport |
|---|---|---|
| User Authentication, Passwords (Argon2id), JWT & Sessions | Node.js Express Backend (`apps/backend`) | MongoDB Atlas (`users`, `sessions`) + `HttpOnly` Refresh Cookies |
| Role-Based Access Control (9 Roles) & Audit Trail | Express RBAC Middleware + `audit.service.ts` | MongoDB Atlas (`audit_logs`, `security_events`) |
| Civic Reports, Assignments, Completion Approvals, Exports | Express Modular Domain Services | MongoDB Atlas (`incidents`, `assignments`, `work_sessions`, `generated_reports`) |
| Notifications & Email Outbox | Express + Resend Outbox + Inngest | MongoDB Atlas (`email_deliveries`, `notifications`) |
| AI Computer Vision & Segmentation | Python FastAPI (`apps/ai-service`) | Private Binary Validation + PyTorch/YOLO Runtime |
| Autonomous AI Operations Agent | Express LangGraph Module (`modules/intelligence`) | MongoDB Atlas (`agent_conversations`, `agent_approvals`, `agent_checkpoints`) |

## 2. Security Controls Implemented
- **Strict JWT Validation**: `HS256` algorithm allowlist, `iss=civicpulse`, `aud=civicpulse-api`, unique `jti`, `sub`, `sessionId`, and zero-downtime key rotation (`JWT_ACCESS_PREVIOUS_SECRET`). Access tokens are held only in volatile React memory (`inMemoryAccessToken`), never in `localStorage` or `sessionStorage`.
- **CSRF & Cookies**: `HttpOnly`, `Secure` (production) cookies with double-submit `civiora_csrf_token` / `X-CSRF-Token` validation on cookie-authenticated mutations.
- **Timing-Safe User Enumeration Defense**: Login runs constant-cost Argon2id verification on unknown accounts and returns generic error responses.
- **Cross-Tab Sync & Query Isolation**: `BroadcastChannel('civiora_auth')` triggers multi-tab logout; `queryClient.clear()` + identity-bound route key (`user.id`) prevents cross-user cache leaks.
- **Upload & Private Storage Security**: Express `imageStorage.service.ts` & FastAPI `_read_upload_bounded` (1 MB streaming chunks, HTTP 413 guard, magic-byte validation, Pillow verification + EXIF transpose, Pydantic `ConfigDict(extra="forbid")`, private directory outside static web roots, and 60s HMAC signed resource URLs).
- **Field Encryption**: AES-256-GCM versioned field encryption helper (`enc:v1:...`) with rotated keyring support (`FIELD_ENCRYPTION_KEY`, `FIELD_ENCRYPTION_PREVIOUS_KEYS`).

## 3. Required Environment Variables Before Production Go-Live
- **Render (`civiora-api`)**: `MONGODB_URI`, `JWT_ACCESS_SECRET` (64+ chars), `JWT_REFRESH_SECRET` (64+ chars), `JWT_MFA_SECRET`, `FIELD_ENCRYPTION_KEY`, `EVIDENCE_SIGNING_SECRET`, `REDIS_URL`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `AI_SERVICE_KEY`, `CLOUDINARY_*` (for private authenticated cloud object storage), `SENTRY_DSN`, and optional `GEMINI_API_KEY` / `OPENAI_API_KEY` / `LIVEKIT_*`.
- **Render (`civiora-ai`)**: `ENVIRONMENT=production`, `AI_REQUIRE_AUTH=true`, `AI_SERVICE_SECRET` (matching backend `AI_SERVICE_KEY`), `CORS_ORIGINS`.
- **Vercel (`apps/web`)**: `VITE_API_URL`, `VITE_WS_URL`, `VITE_GOOGLE_MAPS_API_KEY`.

## 4. Database Rollback & Recovery Procedure
1. **MongoDB Atlas Snapshot**: Verify automated Atlas Continuous Cloud Backup snapshot exists before deploying schema/index migrations.
2. **Application Rollback**: Revert Render service to the previous healthy commit/deploy and Vercel production alias to the prior deployment.
3. **Key Rotation Rollback**: Retain retiring keys in `JWT_ACCESS_PREVIOUS_SECRET` and `FIELD_ENCRYPTION_PREVIOUS_KEYS` until all active sessions/records finish rotating.
