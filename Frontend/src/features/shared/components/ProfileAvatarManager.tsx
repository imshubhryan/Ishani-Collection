import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type ReactElement,
} from "react";
import { ApiError } from "../api/apiClient";
import { useToast } from "../state/toastContext";
import { Avatar } from "./Avatar";
import { Button } from "./Button";
import { ConfirmDialog } from "./ConfirmDialog";

const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/avif",
]);

interface ProfileAvatarManagerProps {
  avatarUrl?: string | null;
  userName: string;
  onUpload: (file: File, onProgress: (percent: number) => void) => Promise<void>;
  onRemove: () => Promise<void>;
  disabled?: boolean;
}

export function ProfileAvatarManager({
  avatarUrl,
  userName,
  onUpload,
  onRemove,
  disabled = false,
}: ProfileAvatarManagerProps): ReactElement {
  const { showToast } = useToast();
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const clearPreview = (): void => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setPreviewUrl(null);
    setSelectedFile(null);
    setUploadProgress(0);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>): void => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) {
      return;
    }

    if (!ALLOWED_TYPES.has(file.type.toLowerCase())) {
      setError("Please select a JPEG, PNG, WEBP, or AVIF image.");
      e.target.value = "";
      return;
    }

    if (file.size > MAX_AVATAR_BYTES) {
      setError("Profile picture must be 5 MB or smaller.");
      e.target.value = "";
      return;
    }

    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleSaveUpload = async (): Promise<void> => {
    if (!selectedFile || uploading || removing) {
      return;
    }

    setUploading(true);
    setUploadProgress(0);
    setError(null);
    try {
      await onUpload(selectedFile, (percent) => {
        setUploadProgress(percent);
      });
      clearPreview();
      showToast("Profile picture updated.", "success");
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Could not upload profile picture. Please try again.";
      setError(msg);
      showToast(msg, "error");
    } finally {
      setUploading(false);
    }
  };

  const handleRemove = async (): Promise<void> => {
    if (!avatarUrl || uploading || removing) {
      return;
    }

    setRemoving(true);
    setError(null);
    try {
      await onRemove();
      clearPreview();
      setConfirmRemoveOpen(false);
      showToast("Profile picture removed.", "success");
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Could not remove profile picture. Please try again.";
      setError(msg);
      showToast(msg, "error");
    } finally {
      setRemoving(false);
    }
  };

  const busy = disabled || uploading || removing;
  const hasCustomAvatar = Boolean(avatarUrl && avatarUrl.trim().length > 0);
  const displayedSrc = previewUrl ?? avatarUrl ?? null;

  return (
    <div className="ic-avatar-manager">
      <div className="ic-avatar-manager-row">
        <Avatar
          src={displayedSrc}
          alt={previewUrl ? `${userName} selected preview` : `${userName} profile picture`}
          size="xl"
          className={previewUrl ? "is-preview" : ""}
        />

        <div className="ic-avatar-manager-controls">
          <div className="ic-avatar-manager-title-row">
            <strong className="ic-avatar-manager-title">Profile Photo</strong>
            {previewUrl ? (
              <span className="ic-helper">Preview ready — save to apply</span>
            ) : (
              <span className="ic-helper">JPEG, PNG, WEBP, or AVIF up to 5 MB</span>
            )}
          </div>

          <input
            ref={fileInputRef}
            id={inputId}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            onChange={handleFileChange}
            disabled={busy}
            className="ic-sr-only"
          />

          <div className="ic-avatar-manager-actions">
            {selectedFile ? (
              <>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  loading={uploading}
                  onClick={() => void handleSaveUpload()}
                  disabled={busy}
                >
                  {uploading ? `Uploading ${uploadProgress}%` : "Save Photo"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={clearPreview}
                  disabled={busy}
                >
                  Cancel
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={busy}
                >
                  {hasCustomAvatar ? "Change Photo" : "Upload Photo"}
                </Button>
                {hasCustomAvatar ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="ic-btn-danger"
                    loading={removing}
                    onClick={() => setConfirmRemoveOpen(true)}
                    disabled={busy}
                  >
                    {removing ? "Removing..." : "Remove Photo"}
                  </Button>
                ) : null}
              </>
            )}
          </div>

          {uploading ? (
            <div className="ic-admin-upload-progress" aria-live="polite">
              <div className="ic-admin-upload-progress-head">
                <span>Uploading photo...</span>
                <span>{uploadProgress}%</span>
              </div>
              <div className="ic-admin-upload-progress-track">
                <div
                  className="ic-admin-upload-progress-fill"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {error ? (
        <div className="ic-alert ic-alert-error" role="alert">
          {error}
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmRemoveOpen}
        title="Remove Profile Photo"
        description="Are you sure you want to remove your profile photo and return to the default avatar?"
        confirmLabel={removing ? "Removing..." : "Remove Photo"}
        confirmLoading={removing}
        onConfirm={() => void handleRemove()}
        onClose={() => {
          if (!removing) {
            setConfirmRemoveOpen(false);
          }
        }}
      />
    </div>
  );
}
