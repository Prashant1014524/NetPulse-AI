from dataclasses import dataclass
import os


@dataclass(frozen=True)
class Settings:
    service_token: str
    allowed_origins: tuple[str, ...]

    @classmethod
    def from_environment(cls):
        origins = os.environ.get("AI_CORS_ORIGINS", "").split(",")
        return cls(
            service_token=os.environ.get("AI_SERVICE_TOKEN", ""),
            allowed_origins=tuple(origin.strip() for origin in origins if origin.strip()),
        )
