from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Typed application settings loaded from environment variables."""

    app_name: str = "CiteVault API"
    app_env: str = "development"
    app_version: str = "0.1.0"
    cors_origins: str = "http://localhost:3000"

    database_url: str = ""
    redis_url: str = ""
    cache_ttl_seconds: int = 300
    rate_limit_requests_per_minute: int = 30

    aws_region: str = "us-east-1"
    aws_s3_bucket: str = ""
    aws_s3_prefix: str = ""
    s3_presigned_url_expires_seconds: int = 900

    llm_provider: str = "gemini"
    llm_fallback_providers: str = ""
    llm_api_key: str = ""
    llm_chat_model: str = "gemini-3.5-flash-lite"
    llm_embedding_model: str = "gemini-embedding-001"
    openai_api_key: str = ""
    openai_chat_model: str = "gpt-4o-mini"
    openai_embedding_model: str = "text-embedding-3-small"
    anthropic_api_key: str = ""
    anthropic_chat_model: str = "claude-3-5-haiku-latest"
    embedding_dimensions: int = 768
    max_upload_bytes: int = 10 * 1024 * 1024

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origin_list(self) -> list[str]:
        """Parse comma-separated CORS origins into a clean list."""
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def fallback_provider_list(self) -> list[str]:
        """Parse comma-separated fallback LLM provider names in priority order."""
        return [
            p.strip().lower()
            for p in self.llm_fallback_providers.split(",")
            if p.strip()
        ]


@lru_cache
def get_settings() -> Settings:
    """Return a cached Settings instance."""
    return Settings()
