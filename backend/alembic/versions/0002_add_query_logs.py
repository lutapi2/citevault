"""Add query_logs table for latency and token telemetry.

Revision ID: 0002_add_query_logs
Revises: 0001_initial_pgvector_schema
Create Date: 2026-12-14
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0002_add_query_logs"
down_revision: str | None = "0001_initial_pgvector_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "query_logs",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("question", sa.Text(), nullable=False),
        sa.Column("answer", sa.Text(), nullable=False),
        sa.Column("top_k", sa.Integer(), nullable=False),
        sa.Column("retrieved_count", sa.Integer(), nullable=False),
        sa.Column("used_citation_count", sa.Integer(), nullable=False),
        sa.Column("prompt_tokens_estimate", sa.Integer(), nullable=False),
        sa.Column("completion_tokens_estimate", sa.Integer(), nullable=False),
        sa.Column("total_tokens_estimate", sa.Integer(), nullable=False),
        sa.Column("latency_ms", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("model_name", sa.String(length=120), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["workspace_id"],
            ["workspaces.id"],
            name=op.f("fk_query_logs_workspace_id_workspaces"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_query_logs")),
    )
    op.create_index(
        op.f("ix_query_logs_workspace_id"),
        "query_logs",
        ["workspace_id"],
        unique=False,
    )
    op.create_index(
        "ix_query_logs_workspace_created",
        "query_logs",
        ["workspace_id", "created_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_query_logs_workspace_created", table_name="query_logs")
    op.drop_index(op.f("ix_query_logs_workspace_id"), table_name="query_logs")
    op.drop_table("query_logs")
