"""Validation of Nimi model results at the resume business boundary."""

import json
from typing import Any
from unittest.mock import AsyncMock

import pytest

from app import llm
from app.routers import enrichment
from app.services import improver


@pytest.mark.parametrize("completion", [llm.complete, llm.complete_json])
async def test_prompt_limit_uses_dedicated_exception(completion: Any) -> None:
    from app.ai_limits import MAX_PROMPT_CHARACTERS, PromptSizeError

    with pytest.raises(PromptSizeError, match="AI prompt exceeds"):
        await completion("x" * (MAX_PROMPT_CHARACTERS + 1))


async def test_content_retry_repairs_malformed_optional_keyword_field(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A consumed optional field is repaired before suggestions can slice it."""
    malformed = {
        "required_skills": [],
        "preferred_skills": [],
        "keywords": [],
        "key_responsibilities": None,
    }
    repaired = {
        "required_skills": [],
        "preferred_skills": [],
        "keywords": [],
        "key_responsibilities": ["Lead reliable API delivery"],
    }
    router = AsyncMock()
    router.side_effect = [json.dumps(malformed), json.dumps(repaired)]
    monkeypatch.setattr(llm, "request", router)

    result = await llm.complete_json(
        "synthetic job",
        retries=1,
        schema_type="keywords",
        response_validator=improver._validate_keyword_result,
    )
    suggestions = improver.generate_improvements(result)

    assert router.await_count == 2
    assert suggestions == [
        {
            "suggestion": "Aligned experience with: Lead reliable API delivery",
            "lineNumber": None,
        }
    ]


def test_enrichment_uses_valid_legacy_field_when_canonical_field_is_empty() -> None:
    result = enrichment._validate_enhancement_result(
        {
            "additional_bullets": [],
            "enhanced_description": ["Improved factual bullet"],
        }
    )

    assert result["additional_bullets"] == ["Improved factual bullet"]


@pytest.mark.parametrize(
    "array_content",
    [
        'Here is the result: [{"changes": []}]',
        '```json\n[{"changes": []}]\n```',
        'Here is the result: [{"changes": []}',
        'Here is the result: [null, {"changes": []}',
        'Result: ["note, {"changes": [1]}, {"changes": [2]}',
        'Result: [null, "note, {"changes": []}, {"changes": [2]}',
        "Here is the result: " + "[" * 10_000 + '{"changes": []}' + "]" * 10_000,
    ],
    ids=[
        "prose-prefixed",
        "fenced",
        "unclosed-array",
        "unclosed-array-with-scalar",
        "unclosed-array-with-unclosed-string",
        "unclosed-array-with-scalar-and-unclosed-string",
        "deeply-nested-array",
    ],
)
async def test_top_level_array_gets_corrective_retry(
    monkeypatch: pytest.MonkeyPatch,
    array_content: str,
) -> None:
    router = AsyncMock()
    array_response = json.dumps([{"changes": []}])
    array_response = array_content
    router.side_effect = [array_response, json.dumps({"changes": []})]
    monkeypatch.setattr(llm, "request", router)
    result = await llm.complete_json("synthetic", retries=1, schema_type="diff")

    assert result == {"changes": []}
    assert router.await_count == 2
    retry_system = router.await_args_list[1].args[1]["system"]
    assert "valid JSON object" in retry_system


@pytest.mark.parametrize(
    "prefix",
    [
        "Notes [schema v2] and citation [1] follow.\n",
        "Notes [draft citation missing its closing delimiter\n",
    ],
    ids=["closed-brackets", "unmatched-non-json-bracket"],
)
async def test_bracketed_prose_before_object_is_salvaged_without_retry(
    monkeypatch: pytest.MonkeyPatch,
    prefix: str,
) -> None:
    router = AsyncMock()
    response = json.dumps({"changes": []})
    response = prefix + '{"changes": []}'
    router.return_value = response
    monkeypatch.setattr(llm, "request", router)

    result = await llm.complete_json("synthetic", retries=1, schema_type="diff")

    assert result == {"changes": []}
    assert router.await_count == 1


async def test_validator_must_return_an_object(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    router = AsyncMock()
    router.side_effect = [json.dumps({"ok": True}), json.dumps({"ok": True})]
    monkeypatch.setattr(llm, "request", router)

    with pytest.raises(
        ValueError, match="Response validator must return a JSON object"
    ):
        await llm.complete_json(
            "synthetic",
            retries=1,
            response_validator=lambda _result: [],  # type: ignore[return-value]
        )

    assert router.await_count == 2


async def test_skill_plan_retries_non_text_strategy_notes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    router = AsyncMock()
    router.side_effect = [
        json.dumps({"target_skills": [], "strategy_notes": False}),
        json.dumps({"target_skills": [], "strategy_notes": "Keep claims grounded"}),
    ]
    monkeypatch.setattr(llm, "request", router)

    result = await llm.complete_json(
        "synthetic",
        retries=1,
        response_validator=improver._validate_skill_plan_result,
    )

    assert result["strategy_notes"] == "Keep claims grounded"
    assert router.await_count == 2
