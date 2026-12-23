"""AWS S3 object storage helper for raw document uploads and presigned URLs."""

import logging
import re
import uuid
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.core.config import get_settings

logger = logging.getLogger(__name__)

_SAFE_NAME_RE = re.compile(r"[^a-zA-Z0-9._-]+")


def build_document_s3_key(workspace_id: uuid.UUID, sha256: str, filename: str) -> str:
    """Build a deterministic, tenant-scoped S3 object key for a source document."""
    base = Path(filename).name or "document"
    safe_name = _SAFE_NAME_RE.sub("_", base).strip("._") or "document"
    return f"workspaces/{workspace_id}/{sha256}/{safe_name[:120]}"


class S3DocumentStorage:
    """Stores original PDF/Markdown documents in AWS S3 and serves presigned URLs."""

    def __init__(
        self,
        *,
        bucket: str = "",
        region: str = "us-east-1",
        prefix: str = "",
        client: Any | None = None,
    ) -> None:
        self.bucket = bucket.strip()
        self.region = region.strip() or "us-east-1"
        self.prefix = prefix.strip().strip("/")
        self._client = client

    @property
    def enabled(self) -> bool:
        """Return True when an S3 bucket (or injected test client) is configured."""
        return bool(self.bucket and (self._client is not None or bool(self.region)))

    def _get_client(self) -> Any | None:
        if self._client is not None:
            return self._client
        if not self.bucket:
            return None
        try:
            import boto3

            self._client = boto3.client("s3", region_name=self.region)
            return self._client
        except Exception as exc:  # pragma: no cover - defensive runtime fallback
            logger.warning("Failed to initialize boto3 S3 client: %s", exc)
            return None

    def _full_key(self, workspace_id: uuid.UUID, sha256: str, filename: str) -> str:
        rel_key = build_document_s3_key(workspace_id, sha256, filename)
        return f"{self.prefix}/{rel_key}" if self.prefix else rel_key

    def upload_document(
        self,
        *,
        workspace_id: uuid.UUID,
        sha256: str,
        filename: str,
        content_type: str,
        raw_bytes: bytes,
    ) -> str | None:
        """Upload raw bytes to S3 and return the object key, or None if disabled."""
        client = self._get_client()
        if client is None or not self.bucket:
            return None
        key = self._full_key(workspace_id, sha256, filename)
        client.put_object(
            Bucket=self.bucket,
            Key=key,
            Body=raw_bytes,
            ContentType=content_type,
        )
        return key

    def generate_download_url(
        self,
        *,
        workspace_id: uuid.UUID,
        sha256: str,
        filename: str,
        expires_in_seconds: int = 900,
    ) -> str | None:
        """Generate a time-limited presigned GET URL for viewing the original document."""
        client = self._get_client()
        if client is None or not self.bucket:
            return None
        key = self._full_key(workspace_id, sha256, filename)
        return str(
            client.generate_presigned_url(
                ClientMethod="get_object",
                Params={"Bucket": self.bucket, "Key": key},
                ExpiresIn=expires_in_seconds,
            )
        )

    def delete_document(
        self,
        *,
        workspace_id: uuid.UUID,
        sha256: str,
        filename: str,
    ) -> bool:
        """Delete a document object from S3 if storage is enabled."""
        client = self._get_client()
        if client is None or not self.bucket:
            return False
        key = self._full_key(workspace_id, sha256, filename)
        client.delete_object(Bucket=self.bucket, Key=key)
        return True


@lru_cache
def get_document_storage() -> S3DocumentStorage:
    """Return a cached S3DocumentStorage configured from application settings."""
    settings = get_settings()
    return S3DocumentStorage(
        bucket=settings.aws_s3_bucket,
        region=settings.aws_region,
        prefix=settings.aws_s3_prefix,
    )
