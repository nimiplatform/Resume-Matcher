"""Private UTF-8 pipes between the document worker and its Electron host."""

import asyncio
import json
import sys
import uuid
from typing import Any

_pending: dict[str, asyncio.Future[Any]] = {}
_connected = False


def _send(packet: dict[str, Any]) -> None:
    print(json.dumps(packet, ensure_ascii=False), file=sys.stdout, flush=True)


async def request(operation: str, payload: dict[str, Any]) -> Any:
    if not _connected:
        raise RuntimeError("Open Resume Matcher through Nimi Home to use a model.")
    key = uuid.uuid4().hex
    future = asyncio.get_running_loop().create_future()
    _pending[key] = future
    try:
        _send({"id": key, "operation": operation, "payload": payload})
        return await future
    except asyncio.CancelledError:
        _send({"cancel": key})
        raise
    finally:
        _pending.pop(key, None)


async def read_replies() -> None:
    global _connected
    _connected = True
    try:
        while line := await asyncio.to_thread(sys.stdin.readline):
            packet = json.loads(line)
            future = _pending.get(packet["id"])
            if future is None or future.done():
                continue
            if "error" in packet:
                future.set_exception(RuntimeError(packet["error"]))
            else:
                future.set_result(packet["result"])
    finally:
        _connected = False
        for future in _pending.values():
            if not future.done():
                future.set_exception(RuntimeError("Resume Matcher session ended."))


def connected() -> bool:
    return _connected
