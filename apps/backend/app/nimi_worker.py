"""Serve one PC workspace over an authenticated, loopback-only business API."""

import asyncio
import os
import secrets
import socket
from pathlib import Path

import uvicorn
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.datastructures import Headers
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.config import settings
from app.main import app
from app.nimi_worker_channel import _send, read_replies


class WorkspaceBackend:
    """Authenticate each private request and cancel a disconnected caller's mutation."""

    def __init__(self, application: ASGIApp, token: str) -> None:
        self.application = application
        self.token = token.encode()

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.application(scope, receive, send)
            return
        presented = Headers(scope=scope).get("X-Resume-Process", "").encode()
        if not secrets.compare_digest(presented, self.token):
            await Response(status_code=403)(scope, receive, send)
            return
        if scope["method"] in {"GET", "HEAD"}:
            await self.application(scope, receive, send)
            return

        # Uvicorn reports disconnect on receive. Keep at most one input chunk
        # ahead of FastAPI while it reads a multipart upload or runs a model task.
        body: asyncio.Queue[Message] = asyncio.Queue(maxsize=1)
        operation = asyncio.create_task(self.application(scope, body.get, send))

        async def observe() -> None:
            while True:
                message = await receive()
                if message["type"] == "http.disconnect":
                    return
                await body.put(message)

        observer = asyncio.create_task(observe())
        try:
            done, _ = await asyncio.wait(
                {operation, observer}, return_when=asyncio.FIRST_COMPLETED
            )
            if operation in done:
                await operation
            else:
                await observer
        finally:
            observer.cancel()
            operation.cancel()
            await asyncio.gather(observer, operation, return_exceptions=True)


async def serve() -> None:
    token = os.environ["RESUME_PROCESS_TOKEN"]
    print_root = Path(os.environ["RESUME_PRINT_ROOT"])

    @app.get("/api/v1/workspace")
    async def workspace() -> dict[str, str]:
        return {"id": os.environ["RESUME_WORKSPACE_ID"]}

    @app.get("/print/{document}/{record}")
    async def print_document(document: str, record: str) -> FileResponse:
        return FileResponse(print_root / "index.html")

    app.mount(
        "/assets", StaticFiles(directory=print_root / "assets"), name="print-assets"
    )
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        settings.frontend_base_url = f"http://127.0.0.1:{sock.getsockname()[1]}"

        class WorkspaceServer(uvicorn.Server):
            async def startup(self, sockets: list[socket.socket] | None = None) -> None:
                await super().startup(sockets=sockets)
                if self.started:
                    _send({"port": sock.getsockname()[1]})

        server = WorkspaceServer(
            uvicorn.Config(
                WorkspaceBackend(app, token), log_level="warning", access_log=False
            )
        )

        async def watch_parent() -> None:
            try:
                await read_replies()
            finally:
                server.should_exit = True

        monitor = asyncio.create_task(watch_parent())
        try:
            await server.serve(sockets=[sock])
        finally:
            monitor.cancel()


if __name__ == "__main__":
    asyncio.run(serve())
