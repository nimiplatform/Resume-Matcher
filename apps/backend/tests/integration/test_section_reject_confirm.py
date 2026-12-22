"""Integration coverage for section-by-section rejection during tailor confirm."""

import copy
import json
from collections.abc import AsyncIterator
from typing import Any
from unittest.mock import AsyncMock

import pytest
from httpx import ASGITransport, AsyncClient

from app.database import Database
from app.main import app
from app.routers import resumes
from app.schemas.models import ImproveDiffResult, ResumeChange, ResumeData


@pytest.fixture
async def section_confirm_client(
    isolated_db: Database,
    monkeypatch: pytest.MonkeyPatch,
) -> AsyncIterator[AsyncClient]:
    monkeypatch.setattr(resumes, "_load_config", lambda: {})
    monkeypatch.setattr(resumes, "get_content_language", lambda: "en")
    monkeypatch.setattr(
        resumes,
        "extract_job_keywords",
        AsyncMock(
            return_value={
                "keywords": ["Python", "SQL", "Kubernetes"],
                "required_skills": ["SQL"],
                "company": "Harborline",
            }
        ),
    )
    monkeypatch.setattr(
        resumes, "generate_skill_target_plan", AsyncMock(return_value={"targets": []})
    )
    monkeypatch.setattr(
        resumes,
        "generate_resume_diffs",
        AsyncMock(
            return_value=ImproveDiffResult(
                changes=[
                    ResumeChange(
                        path="summary",
                        action="replace",
                        original="Original summary for data analyst.",
                        value="Tailored summary for Harborline data quality role.",
                        reason="Align summary with role.",
                    ),
                    ResumeChange(
                        path="workExperience[0].description[0]",
                        action="replace",
                        original="Built SQL reports for operations.",
                        value="Engineered weekly SQL reconciliation reports for operations.",
                        reason="Highlight SQL reconciliation.",
                    ),
                    ResumeChange(
                        path="additional.technicalSkills",
                        action="append",
                        value="Kubernetes",
                        reason="Mentioned in job description.",
                    ),
                ]
            )
        ),
    )
    monkeypatch.setattr(
        resumes,
        "refine_resume",
        AsyncMock(side_effect=RuntimeError("synthetic unavailable refinement")),
    )
    monkeypatch.setattr(
        resumes,
        "generate_resume_title",
        AsyncMock(return_value="Data Quality Analyst @ Harborline"),
    )
    async with AsyncClient(
        transport=ASGITransport(app=app, raise_app_exceptions=False),
        base_url="http://test",
    ) as client:
        yield client


def _sample_master() -> dict[str, Any]:
    return ResumeData.model_validate(
        {
            "personalInfo": {
                "name": "Robin Vale",
                "title": "Data Analyst",
                "email": "robin@example.com",
                "phone": "555-0100",
                "location": "Portland, OR",
            },
            "summary": "Original summary for data analyst.",
            "workExperience": [
                {
                    "id": 1,
                    "title": "Data Analyst",
                    "company": "Northbridge Logistics",
                    "years": "2022 - 2025",
                    "description": ["Built SQL reports for operations."],
                }
            ],
            "education": [],
            "personalProjects": [],
            "additional": {
                "technicalSkills": ["SQL", "Python"],
                "languages": [],
                "certificationsTraining": [],
                "awards": [],
            },
        }
    ).model_dump()


async def _create_preview(
    database: Database,
    client: AsyncClient,
) -> tuple[dict[str, Any], dict[str, Any]]:
    original = _sample_master()
    source = await database.create_resume_atomic_master(
        content=json.dumps(original),
        processed_data=original,
        processing_status="ready",
    )
    job = await database.create_job(
        "Data Quality Analyst role requiring SQL reconciliation, Python, and Kubernetes."
    )
    response = await client.post(
        "/api/v1/resumes/improve/preview",
        json={"resume_id": source["resume_id"], "job_id": job["job_id"]},
    )
    assert response.status_code == 200, response.text
    preview = response.json()["data"]
    confirm_payload = {
        "resume_id": source["resume_id"],
        "job_id": job["job_id"],
        "preview_id": preview["preview_id"],
        "improved_data": preview["resume_preview"],
        "improvements": preview["improvements"],
    }
    return original, confirm_payload


async def test_confirm_restores_rejected_sections_from_source_and_preserves_editability(
    isolated_db: Database,
    section_confirm_client: AsyncClient,
) -> None:
    original, payload = await _create_preview(isolated_db, section_confirm_client)

    # Confirm while rejecting both skills and descriptions, accepting only summary.
    confirm_res = await section_confirm_client.post(
        "/api/v1/resumes/improve/confirm",
        json={**payload, "rejected_sections": ["skills", "descriptions"]},
    )
    assert confirm_res.status_code == 200, confirm_res.text
    confirmed = confirm_res.json()["data"]
    tailored_id = confirmed["resume_id"]
    assert tailored_id is not None

    saved_preview = confirmed["resume_preview"]
    assert saved_preview["summary"] == "Tailored summary for Harborline data quality role."
    assert saved_preview["additional"]["technicalSkills"] == original["additional"]["technicalSkills"]
    assert saved_preview["workExperience"][0]["description"] == original["workExperience"][0]["description"]

    # Master resume remains untouched.
    master = await isolated_db.get_resume(payload["resume_id"])
    assert master is not None
    assert master["processed_data"]["summary"] == original["summary"]

    # Tailored resume remains fully editable after section rejection.
    edited = copy.deepcopy(saved_preview)
    edited["summary"] = "Manually refined summary after section rejection."
    patch_res = await section_confirm_client.patch(
        f"/api/v1/resumes/{tailored_id}",
        json=edited,
    )
    assert patch_res.status_code == 200, patch_res.text
    assert (
        patch_res.json()["data"]["processed_resume"]["summary"]
        == "Manually refined summary after section rejection."
    )


async def test_confirm_rejects_unknown_rejected_section_name_fail_closed(
    isolated_db: Database,
    section_confirm_client: AsyncClient,
) -> None:
    _original, payload = await _create_preview(isolated_db, section_confirm_client)

    confirm_res = await section_confirm_client.post(
        "/api/v1/resumes/improve/confirm",
        json={**payload, "rejected_sections": ["nonexistentSection"]},
    )
    assert confirm_res.status_code == 400
