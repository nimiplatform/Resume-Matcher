"""Model operations require the supervised host and retain the caller lifetime."""

import asyncio
from unittest.mock import AsyncMock

import pytest
from httpx import ASGITransport, AsyncClient

from app import llm
from app.main import app


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/config/llm-api-key"),
        ("PUT", "/config/llm-api-key"),
        ("POST", "/config/llm-test"),
        ("POST", "/config/api-keys"),
        ("GET", "/chatgpt/status"),
        ("POST", "/chatgpt/connect"),
    ],
)
async def test_retired_provider_endpoints_are_absent(method: str, path: str) -> None:
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        assert (await client.request(method, "/api/v1" + path)).status_code == 404


async def test_worker_requires_current_nimi_host() -> None:
    with pytest.raises(RuntimeError, match="through Nimi Home"):
        await llm.complete("简历")


async def test_task_keeps_unicode_and_cancellation(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    started = asyncio.Event()

    async def pending(operation: str, payload: dict) -> str:
        assert operation == "generate"
        assert payload["prompt"] == "林岚的简历" and payload["system"] == "只写事实"
        started.set()
        await asyncio.Future()
        raise AssertionError("unreachable")

    host = AsyncMock(side_effect=pending)
    monkeypatch.setattr(llm, "request", host)
    task = asyncio.create_task(llm.complete("林岚的简历", "只写事实"))
    await asyncio.wait_for(started.wait(), 1)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    host.assert_awaited_once()


async def test_worker_disconnect_cancels_generation_before_business_write() -> None:
    from app.nimi_worker import WorkspaceBackend

    started, canceled = asyncio.Event(), asyncio.Event()
    wrote = []

    async def business(scope, receive, send):
        await receive()
        started.set()
        try:
            await asyncio.Future()
            wrote.append(True)
        finally:
            canceled.set()

    events = asyncio.Queue()
    await events.put({"type": "http.request", "body": b"{}", "more_body": False})
    task = asyncio.create_task(
        WorkspaceBackend(business, "test-token")(
            {
                "type": "http",
                "method": "POST",
                "headers": [(b"x-resume-process", b"test-token")],
            },
            events.get,
            AsyncMock(),
        )
    )
    await asyncio.wait_for(started.wait(), 1)
    await events.put({"type": "http.disconnect"})
    await asyncio.wait_for(task, 1)
    assert canceled.is_set() and not wrote
