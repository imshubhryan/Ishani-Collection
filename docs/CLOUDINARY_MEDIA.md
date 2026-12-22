# Cloudinary Media & Upload Pipeline

Implemented in `Backend/src/middlewares/upload.middleware.ts`, `Backend/src/services/cloudinary.service.ts`, `Backend/src/services/profileAvatar.service.ts`, `Backend/src/services/marketing.service.ts`, and `Frontend/src/features/shared/components/ProfileAvatarManager.tsx`.

## Upload Middleware (`upload.middleware.ts`)

- Uses `multer.memoryStorage()` (in-memory buffers, no local disk temp files).
- Allowed MIME types: `image/jpeg`, `image/jpg`, `image/png`, `image/webp`, `image/avif`.
- Max file size: **5 MB** per file (`MAX_AVATAR_BYTES` / Multer limit).
- Exports `uploadAvatarMiddleware` (single `"avatar"` field) and `uploadImagesMiddleware` (up to 8 files).

## Cloudinary Folders & Service (`cloudinary.service.ts`)

Lazy `cloudinary.v2` configuration (`secure: true`) requires `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` (`503 CLOUDINARY_NOT_CONFIGURED` if missing; API secret is never exposed to frontend).

| Asset Type | Cloudinary Folder | Upload Endpoint | Delete Method |
| --- | --- | --- | --- |
| Product & Banner Images | `ishani-collection/fabrics` | `POST /api/admin/uploads/images` | `deleteBannerImage` / `deleteImageStrict` |
| Profile Pictures (Customer & Admin) | `ishani-collection/profile-pictures` | `POST /api/account/profile/avatar`, `POST /api/admin/account/avatar` | `deleteProfilePicture` |

## Strict Deletion & Replacement Safety

- **Banner Deletion (`marketing.service.ts` + `deleteBannerImage`)**: Calls `cloudinary.uploader.destroy(publicId, { resource_type: "image", invalidate: true })` and requires `result === "ok" || result === "not found"` (`502 CLOUDINARY_DELETE_FAILED` otherwise). Database record is not silently deleted if Cloudinary fails.
- **Profile Picture Upload (`profileAvatar.service.ts`)**:
  1. Uploads new image to `ishani-collection/profile-pictures` **first** so failed uploads never lose the existing photo.
  2. Saves `avatarUrl` + `avatarPublicId` to `User` (if user update fails, cleans up the newly uploaded asset).
  3. Deletes `previousPublicId` via `deleteProfilePicture` (errors logged without failing the completed replacement).
- **Profile Picture Removal (`profileAvatar.service.ts`)**:
  1. If `avatarPublicId` exists, awaits strict `deleteProfilePicture(previousPublicId)` **before** clearing DB fields.
  2. Clears `avatarUrl: null` and `avatarPublicId: null` via `userDao.updateAvatar`.
  3. Frontend `ProfileAvatarManager` asks for confirmation via `ConfirmDialog` before calling the remove endpoint and falls back to the local default avatar (`/default-profile-picture-...webp` or initials).
