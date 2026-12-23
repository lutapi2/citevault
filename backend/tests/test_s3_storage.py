import uuid

from app.core.storage import S3DocumentStorage, build_document_s3_key


class _FakeS3Client:
    def __init__(self) -> None:
        self.puts: list[dict] = []
        self.deletes: list[dict] = []
        self.presigns: list[dict] = []

    def put_object(self, **kwargs) -> None:
        self.puts.append(kwargs)

    def delete_object(self, **kwargs) -> None:
        self.deletes.append(kwargs)

    def generate_presigned_url(self, **kwargs) -> str:
        self.presigns.append(kwargs)
        params = kwargs["Params"]
        return f"https://{params['Bucket']}.s3.amazonaws.com/{params['Key']}?sig=fake"


def test_build_document_s3_key_sanitizes_filename() -> None:
    ws_id = uuid.uuid4()
    key = build_document_s3_key(ws_id, "abc123", "../../My Report (Final).pdf")
    assert key == f"workspaces/{ws_id}/abc123/My_Report_Final_.pdf"


def test_s3_storage_upload_presign_and_delete() -> None:
    fake = _FakeS3Client()
    storage = S3DocumentStorage(
        bucket="citevault-docs",
        region="us-east-1",
        prefix="prod",
        client=fake,
    )
    ws_id = uuid.uuid4()

    key = storage.upload_document(
        workspace_id=ws_id,
        sha256="deadbeef",
        filename="contract.pdf",
        content_type="application/pdf",
        raw_bytes=b"%PDF-1.4",
    )
    assert key == f"prod/workspaces/{ws_id}/deadbeef/contract.pdf"
    assert len(fake.puts) == 1

    url = storage.generate_download_url(
        workspace_id=ws_id,
        sha256="deadbeef",
        filename="contract.pdf",
        expires_in_seconds=600,
    )
    assert url is not None and url.startswith("https://citevault-docs.s3.amazonaws.com/")
    assert fake.presigns[0]["ExpiresIn"] == 600

    assert storage.delete_document(workspace_id=ws_id, sha256="deadbeef", filename="contract.pdf")
    assert len(fake.deletes) == 1


def test_s3_storage_disabled_without_bucket() -> None:
    storage = S3DocumentStorage(bucket="")
    ws_id = uuid.uuid4()
    assert storage.enabled is False
    assert (
        storage.upload_document(
            workspace_id=ws_id,
            sha256="x",
            filename="a.pdf",
            content_type="application/pdf",
            raw_bytes=b"123",
        )
        is None
    )
    assert storage.generate_download_url(workspace_id=ws_id, sha256="x", filename="a.pdf") is None
    assert storage.delete_document(workspace_id=ws_id, sha256="x", filename="a.pdf") is False
