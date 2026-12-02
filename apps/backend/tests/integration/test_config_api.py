"""Integration tests for configuration endpoints."""

from unittest.mock import AsyncMock, patch

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import app


@pytest.fixture
def client():
    transport = ASGITransport(app=app)
    return AsyncClient(transport=transport, base_url="http://test")


class TestFeatureConfig:
    """GET/PUT /api/v1/config/features"""

    @patch("app.routers.config._load_config")
    async def test_get_features(self, mock_load, client):
        mock_load.return_value = {
            "enable_cover_letter": True,
            "enable_outreach_message": False,
            "enable_interview_prep": True,
        }
        async with client:
            resp = await client.get("/api/v1/config/features")
        assert resp.status_code == 200
        data = resp.json()
        assert data["enable_cover_letter"] is True
        assert data["enable_outreach_message"] is False
        assert data["enable_interview_prep"] is True

    @patch("app.routers.config._save_config")
    @patch("app.routers.config._load_config")
    async def test_put_features(self, mock_load, mock_save, client):
        mock_load.return_value = {}
        async with client:
            resp = await client.put(
                "/api/v1/config/features",
                json={
                    "enable_cover_letter": True,
                    "enable_interview_prep": True,
                },
            )
        assert resp.status_code == 200
        data = resp.json()
        assert data["enable_cover_letter"] is True
        assert data["enable_interview_prep"] is True
        saved = mock_save.call_args.args[0]
        assert saved["enable_cover_letter"] is True
        assert saved["enable_interview_prep"] is True


class TestFeaturePrompts:
    """GET/PUT /api/v1/config/feature-prompts"""

    @patch("app.routers.config._load_config")
    async def test_get_feature_prompts(self, mock_load, client):
        mock_load.return_value = {
            "cover_letter_prompt": "Custom cover prompt",
            "outreach_message_prompt": "",
        }
        async with client:
            resp = await client.get("/api/v1/config/feature-prompts")

        assert resp.status_code == 200
        data = resp.json()
        assert data["cover_letter_prompt"] == "Custom cover prompt"
        assert data["outreach_message_prompt"] == ""
        assert "{job_description}" in data["cover_letter_default"]
        assert "{resume_data}" in data["cover_letter_default"]
        assert "{output_language}" in data["cover_letter_default"]
        assert "{job_description}" in data["outreach_message_default"]
        assert "{resume_data}" in data["outreach_message_default"]
        assert "{output_language}" in data["outreach_message_default"]

    @patch("app.routers.config._load_config")
    async def test_put_feature_prompts_rejects_missing_placeholders(
        self, mock_load, client
    ):
        mock_load.return_value = {}
        async with client:
            resp = await client.put(
                "/api/v1/config/feature-prompts",
                json={
                    "cover_letter_prompt": "Use {job_description} only",
                },
            )

        assert resp.status_code == 422
        assert resp.json()["detail"] == {
            "code": "missing_placeholders",
            "field": "cover_letter_prompt",
            "missing": ["{resume_data}", "{output_language}"],
        }

    @patch("app.routers.config._save_config")
    @patch("app.routers.config._load_config")
    async def test_put_feature_prompts_strips_and_clears_values(
        self, mock_load, mock_save, client
    ):
        mock_load.return_value = {
            "cover_letter_prompt": "Old cover prompt",
            "outreach_message_prompt": "Old outreach prompt",
        }
        async with client:
            resp = await client.put(
                "/api/v1/config/feature-prompts",
                json={
                    "cover_letter_prompt": "  {job_description}\n{resume_data}\n{output_language}\n  ",
                    "outreach_message_prompt": "   ",
                },
            )

        assert resp.status_code == 200
        saved_config = mock_save.call_args.args[0]
        assert saved_config["cover_letter_prompt"] == (
            "{job_description}\n{resume_data}\n{output_language}"
        )
        assert saved_config["outreach_message_prompt"] == ""
        data = resp.json()
        assert data["cover_letter_prompt"] == (
            "{job_description}\n{resume_data}\n{output_language}"
        )
        assert data["outreach_message_prompt"] == ""


class TestLanguageConfig:
    """GET/PUT /api/v1/config/language"""

    @patch("app.routers.config._load_config")
    async def test_get_language(self, mock_load, client):
        mock_load.return_value = {"ui_language": "en", "content_language": "es"}
        async with client:
            resp = await client.get("/api/v1/config/language")
        assert resp.status_code == 200
        data = resp.json()
        assert data["ui_language"] == "en"
        assert data["content_language"] == "es"
        assert "en" in data["supported_languages"]

    @patch("app.routers.config._save_config")
    @patch("app.routers.config._load_config")
    async def test_put_invalid_language_returns_400(self, mock_load, mock_save, client):
        mock_load.return_value = {}
        async with client:
            resp = await client.put(
                "/api/v1/config/language",
                json={
                    "ui_language": "invalid_lang",
                },
            )
        assert resp.status_code == 400


class TestResetDatabase:
    """POST /api/v1/config/reset"""

    @patch("app.routers.config.db", new_callable=AsyncMock)
    async def test_reset_with_correct_token(self, mock_db, client):
        async with client:
            resp = await client.post(
                "/api/v1/config/reset",
                json={
                    "confirm": "RESET_ALL_DATA",
                },
            )
        assert resp.status_code == 200
        mock_db.reset_database.assert_called_once()

    async def test_reset_without_token_returns_400(self, client):
        async with client:
            resp = await client.post(
                "/api/v1/config/reset",
                json={
                    "confirm": "wrong_token",
                },
            )
        assert resp.status_code == 400

    async def test_reset_missing_body_returns_422(self, client):
        async with client:
            resp = await client.post("/api/v1/config/reset")
        assert resp.status_code == 422


# ---------------------------------------------------------------------------
# Encrypted multi-provider API key store (Workstream B)
# ---------------------------------------------------------------------------


class TestLegacyKeyMigration:
    """migrate_legacy_keys folds config.json secrets into the encrypted store."""

    @pytest.fixture
    def keys_env(self, isolated_db, tmp_path, monkeypatch):
        import app.config as config_module
        from app import crypto
        from app.config import settings

        monkeypatch.setattr(settings, "data_dir", tmp_path)
        monkeypatch.setattr(config_module, "CONFIG_FILE_PATH", tmp_path / "config.json")
        crypto.reset_cache()
        yield isolated_db
        crypto.reset_cache()

    async def test_migration_folds_and_clears_legacy_slots(
        self, keys_env, monkeypatch, tmp_path
    ):
        import json

        import app.config as config_module
        from app.config import get_api_keys_from_config, migrate_legacy_keys

        # Legacy config.json: a plural map AND a single legacy api_key.
        config = {
            "provider": "anthropic",
            "model": "claude",
            "api_keys": {"openai": "legacy-openai"},
            "api_key": "legacy-anthropic-single",
        }
        config_module.CONFIG_FILE_PATH.write_text(json.dumps(config))

        migrate_legacy_keys()

        keys = get_api_keys_from_config()
        assert keys["openai"] == "legacy-openai"
        # The single legacy key is mapped via the active provider (anthropic).
        assert keys["anthropic"] == "legacy-anthropic-single"
        # config.json no longer holds the secrets.
        on_disk = json.loads(config_module.CONFIG_FILE_PATH.read_text())
        assert "api_keys" not in on_disk
        assert "api_key" not in on_disk
        assert on_disk["model"] == "claude"  # non-secret config preserved

    async def test_migration_is_idempotent_and_non_clobbering(
        self, keys_env, monkeypatch
    ):
        import json

        import app.config as config_module

        # Pre-existing encrypted key for openai must NOT be clobbered.
        from app import crypto
        from app.config import get_api_keys_from_config, migrate_legacy_keys

        keys_env.set_api_key_ciphertext("openai", crypto.encrypt("already-stored"))

        config_module.CONFIG_FILE_PATH.write_text(
            json.dumps(
                {"provider": "openai", "api_keys": {"openai": "legacy-should-not-win"}}
            )
        )
        migrate_legacy_keys()
        migrate_legacy_keys()  # idempotent second run

        keys = get_api_keys_from_config()
        assert keys["openai"] == "already-stored"  # not clobbered

    async def test_migration_noop_without_legacy(self, keys_env):
        import app.config as config_module
        from app.config import migrate_legacy_keys

        # No config.json at all → no-op, no crash.
        if config_module.CONFIG_FILE_PATH.exists():
            config_module.CONFIG_FILE_PATH.unlink()
        migrate_legacy_keys()
