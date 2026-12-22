# CampusTalk Security Specification

## 1. Data Invariants

1. **Strict PII Isolation**: `email`, `studentIdMasked`, and `graduationYear` reside exclusively in `/users/{userId}` and are readable/writable only by `request.auth.uid == userId`. Raw Student ID images are never stored in Firestore or on disk.
2. **Nickname-First Public Profiles**: `/profiles/{userId}` stores only anonymous fields (`nickname`, `university`, `department`, `bio`, `interests`, `customInterests`, `verified`). `customInterests` is strictly capped at 10 items.
3. **Immutable Ownership & Timestamps**: `uid`, `senderUid`, `fromUid`, and `createdAt` cannot change after creation. Server timestamp `request.time` is enforced on every `create`/`update`.
4. **Master Gate on Direct Messages**: Reading or writing `/dmRooms/{roomId}/messages/{messageId}` checks parent room membership via `get()` on `/dmRooms/{roomId}`.
5. **Scoped List Queries**: Every `allow list` rule enforces ownership or participant membership directly against `resource.data` (or public anonymous scope for `profiles` where `verified == true` and `campusRooms/*/messages`).
6. **Note on Auth Verification**: Users sign up via Email + Password or Google Sign-In immediately after Student ID verification, so rules check `isSignedIn()` (`request.auth != null`) combined with strict per-user UID matching, field allowlists, and `affectedKeys().hasOnly(...)` guards.

## 2. Adversarial Payloads ("Dirty Dozen")

1. **Cross-User PII Read**: Non-owner requests `GET /users/victimUid`. -> **DENIED**
2. **Shadow Field Injection on Profile**: Owner updates profile adding `isAdmin: true`. -> **DENIED** (`hasOnly`)
3. **Custom Hobby Overflow**: Owner sets `customInterests` with 11 items. -> **DENIED** (`size() <= 10`)
4. **Nickname Poisoning**: Owner sets `nickname` to 150-char string. -> **DENIED** (`size() <= 24`)
5. **Identity Spoofing on DM**: User A creates DM message with `senderUid: "userB"`. -> **DENIED**
6. **Unauthorized DM Eavesdrop**: User C (not in `participants`) reads `/dmRooms/A__B/messages/m1`. -> **DENIED**
7. **Self Friend Request**: User A sends request where `fromUid == toUid`. -> **DENIED**
8. **Spoofed Friend Acceptance**: Sender tries to mark own sent request as `accepted`. -> **DENIED**
9. **Terminal State Mutation**: Updating a `friendRequest` already marked `declined` or `accepted`. -> **DENIED**
10. **Client Timestamp Forgery**: Creating a message with backdated `createdAt`. -> **DENIED** (`== request.time`)
11. **ID Poisoning**: Creating a document with a 200-char or invalid-character ID. -> **DENIED** (`isValidId`)
12. **Blanket Unauthenticated Read**: Unauthenticated client lists `/profiles` or `/campusRooms/global/messages`. -> **DENIED**
